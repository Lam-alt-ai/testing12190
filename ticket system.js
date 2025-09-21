// ==========================
// Ticket System  
// ==========================
require('dotenv').config();
const express = require('express');
const app = express();
const {
  Client,
  GatewayIntentBits,
  Partials,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  Events,
  ChannelType,
} = require('discord.js');

app.get('/', (req, res) => res.send('Bot is alive!'));
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Keep-alive server running on port ${PORT}`));

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.User],
});

// ==========================
// SETTINGS (IDs)
// ==========================
const TICKET_PANEL_CHANNEL = '1404074560952991874';
const TICKET_STAFF_ROLE_ID = '1403678883307458631';
const MODELING_CHANNEL = '1410223583795482796';
const SCRIPTING_CHANNEL = '1410223620638118079';

// ==========================
// HELPER FUNCTION
// ==========================
async function safeFetchChannel(id) {
  try {
    return await client.channels.fetch(id);
  } catch (e) {
    console.error(`Failed to fetch channel ${id}:`, e?.message ?? e);
    return null;
  }
}

// ==========================
// TICKET TYPES
// ==========================
const ticketTypes = {
  general: { label: 'General Support', description: 'Help, questions, or small issues.', questions: ['Describe your issue', 'Provide examples/screenshots'] },
  staff: { label: 'Staff Action Request', description: 'Report rule breaks or ask for mod/admin help.', questions: ['Who’s involved?', 'What happened?', 'Any proof/screenshots?'] },
  commissions: { label: 'Commissions & Hiring', description: 'Hiring someone or offering a job.', questions: ['What is the job?', 'Payment / Budget', 'Number of developers needed', 'Timeframe / Deadline', 'Any extra info?'] },
  contest: { label: 'Contest & Event Help', description: 'Questions about contests, events, or submissions.', questions: ['Which contest/event?', 'Your question or entry details?'] },
  partnership: { label: 'Partnership & Collaboration', description: 'Groups, servers, or creators wanting to work with us.', questions: ['Your group/server name?', 'Idea / offer?', 'Why benefit both sides?'] },
};

// ==========================
// ON READY: POST PANEL
// ==========================
client.once(Events.ClientReady, async () => {
  console.log(`✅ Logged in as ${client.user.tag}`);
  try {
    const ch = await safeFetchChannel(TICKET_PANEL_CHANNEL);
    if (!ch?.isTextBased()) return;

    const msgs = await ch.messages.fetch({ limit: 20 }).catch(() => null);
    const botMsg = msgs?.find(m => m.author?.id === client.user.id);
    if (botMsg) return;

    const embed = new EmbedBuilder()
      .setTitle('🎟 Create a Ticket')
      .setDescription('Click the button below to start a ticket.\nPick the ticket type that best fits your needs.')
      .setColor('Blue');

    const btn = new ButtonBuilder()
      .setCustomId('create_ticket')
      .setLabel('Create Ticket')
      .setStyle(ButtonStyle.Primary);

    await ch.send({ embeds: [embed], components: [new ActionRowBuilder().addComponents(btn)] });
    console.log('Ticket panel posted.');
  } catch (e) {
    console.error('Ticket panel error:', e);
  }
});

// ==========================
// TICKET SYSTEM DATA
// ==========================
const ticketMap = new Map();

// ==========================
// INTERACTION HANDLER
// ==========================
client.on(Events.InteractionCreate, async (interaction) => {
  try {
    // ------ CREATE TICKET BUTTON ------
    if (interaction.isButton() && interaction.customId === 'create_ticket') {
      const menu = new StringSelectMenuBuilder().setCustomId('ticket_select').setPlaceholder('Pick a ticket type...');
      for (const key in ticketTypes) {
        menu.addOptions({ label: ticketTypes[key].label, description: ticketTypes[key].description, value: key });
      }
      return interaction.reply({ content: 'Select a ticket type:', components: [new ActionRowBuilder().addComponents(menu)], ephemeral: true });
    }

    // ------ SELECT MENU ------
    if (interaction.isStringSelectMenu() && interaction.customId === 'ticket_select') {
      const choice = interaction.values[0];
      const selected = ticketTypes[choice];
      const modal = new ModalBuilder().setCustomId(`ticket_modal_${choice}`).setTitle(`${selected.label} Ticket`);
      selected.questions.forEach((q, i) => modal.addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId(`tq${i}`).setLabel(q).setStyle(TextInputStyle.Paragraph).setRequired(true)
        )
      ));
      return interaction.showModal(modal);
    }

    // ------ MODAL SUBMIT FOR TICKET ------
    if (interaction.isModalSubmit() && interaction.customId.startsWith('ticket_modal_')) {
      await interaction.deferReply({ ephemeral: true });
      const choice = interaction.customId.replace('ticket_modal_', '');
      const selected = ticketTypes[choice];
      const answers = selected.questions.map((_, i) => interaction.fields.getTextInputValue(`tq${i}`) || 'No answer');

      const panelChannel = await safeFetchChannel(TICKET_PANEL_CHANNEL);
      if (!panelChannel) return interaction.editReply({ content: 'Ticket panel channel missing.' });

      const thread = await panelChannel.threads.create({
        name: `ticket-${interaction.user.username}`,
        autoArchiveDuration: 1440,
        type: ChannelType.PrivateThread,
        reason: `Ticket opened by ${interaction.user.tag}`,
      });
      await thread.members.add(interaction.user.id).catch(() => {});
      const staffRole = thread.guild.roles.cache.get(TICKET_STAFF_ROLE_ID);
      staffRole?.members.forEach(m => thread.members.add(m.id).catch(() => {}));

      const closeBtn = new ButtonBuilder().setCustomId(`close_ticket`).setLabel('Close Ticket').setStyle(ButtonStyle.Danger);
      const approveBtn = new ButtonBuilder().setCustomId(`comm_approve`).setLabel('Approve').setStyle(ButtonStyle.Success);
      const denyBtn = new ButtonBuilder().setCustomId(`comm_deny`).setLabel('Deny').setStyle(ButtonStyle.Danger);

      const ticketEmbed = new EmbedBuilder()
        .setTitle(`Ticket: ${selected.label}`)
        .setDescription(`Hello <@${interaction.user.id}> and <@&${TICKET_STAFF_ROLE_ID}>,\n\n${selected.questions.map((q,i)=>`**${q}**\n${answers[i]}`).join('\n\n')}`)
        .setColor('Blue');

      const msg = await thread.send({ embeds: [ticketEmbed], components: [new ActionRowBuilder().addComponents(closeBtn, approveBtn, denyBtn)] });
      ticketMap.set(thread.id, { ticketType: choice, userId: interaction.user.id, answers, messageId: msg.id, approved: false, denied: false });
      return interaction.editReply({ content: '🎟 Your ticket has been created.' });
    }

    // ------ CLOSE BUTTON ------
    if (interaction.isButton() && interaction.customId === 'close_ticket') {
      await interaction.deferReply({ ephemeral: true });
      const thread = interaction.channel;
      const state = ticketMap.get(thread.id);

      try { await thread.setName(`${thread.name} (CLOSED)`); await thread.setLocked(true); await thread.setArchived(true); } catch {}

      if (state) {
        try {
          const msg = await thread.messages.fetch(state.messageId);
          const row = msg.components[0];
          row.components.forEach(c => c.setDisabled(true));
          await msg.edit({ components: [row] });
        } catch {}
      }

      await interaction.editReply({ content: 'Ticket closed.' });
    }

    // ------ DENY BUTTON ------
    if (interaction.isButton() && interaction.customId === 'comm_deny') {
      const thread = interaction.channel;
      const state = ticketMap.get(thread.id);
      if (state?.approved) return interaction.reply({ content: 'This ticket has already been approved and cannot be denied.', ephemeral: true });

      const modal = new ModalBuilder().setCustomId('deny_modal').setTitle('Deny Reason').addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('deny_reason').setLabel('Reason for denying').setStyle(TextInputStyle.Paragraph).setRequired(true)
        )
      );
      return interaction.showModal(modal);
    }

    // ------ DENY MODAL SUBMIT ------
    if (interaction.isModalSubmit() && interaction.customId === 'deny_modal') {
      await interaction.deferReply({ ephemeral: true });
      const reason = interaction.fields.getTextInputValue('deny_reason');
      const thread = interaction.channel;
      const state = ticketMap.get(thread.id);

      if (state) {
        const msg = await thread.messages.fetch(state.messageId);
        const row = msg.components[0];
        row.components.forEach(c => c.setDisabled(true));
        await msg.edit({ components: [row] });
        await thread.send(`❌ Ticket denied.\nReason: ${reason}`);
        ticketMap.set(thread.id, { ...state, denied: true });
      }

      await interaction.editReply({ content: 'Deny submitted successfully.' });
    }

    // ------ APPROVE BUTTON ------
    if (interaction.isButton() && interaction.customId === 'comm_approve') {
      const thread = interaction.channel;
      const state = ticketMap.get(thread.id);
      if (state?.denied) return interaction.reply({ content: 'This ticket has already been denied and cannot be approved.', ephemeral: true });

      const modal = new ModalBuilder().setCustomId('approve_modal').setTitle('Approve Ticket').addComponents(
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('job_title').setLabel('Job Title').setStyle(TextInputStyle.Short).setRequired(true)),
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('payment').setLabel('Payment').setStyle(TextInputStyle.Short).setRequired(true)),
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('num_devs').setLabel('Developers Needed').setStyle(TextInputStyle.Short).setRequired(true)),
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('deadline').setLabel('Deadline').setStyle(TextInputStyle.Short).setRequired(true))
      );
      return interaction.showModal(modal);
    }

    // ------ APPROVE MODAL SUBMIT ------
    if (interaction.isModalSubmit() && interaction.customId === 'approve_modal') {
      await interaction.deferReply({ ephemeral: true });
      const jobData = {
        jobTitle: interaction.fields.getTextInputValue('job_title'),
        payment: interaction.fields.getTextInputValue('payment'),
        numDevs: interaction.fields.getTextInputValue('num_devs'),
        deadline: interaction.fields.getTextInputValue('deadline'),
      };

      const channelMenu = new StringSelectMenuBuilder()
        .setCustomId('approve_channel_select')
        .setPlaceholder('Select channels')
        .addOptions(
          { label: 'Modeling', value: 'modeling' },
          { label: 'Scripting', value: 'scripting' }
        )
        .setMinValues(1)
        .setMaxValues(2);

      await interaction.channel.send({ content: `✅ Job submitted. Select channels:`, components: [new ActionRowBuilder().addComponents(channelMenu)] });
      ticketMap.set(interaction.channel.id, { ...ticketMap.get(interaction.channel.id), jobData, approved: true });
      await interaction.editReply({ content: 'Job info saved. Select channels in thread.' });
    }

    // ------ CHANNEL SELECT AFTER APPROVE ------
    if (interaction.isStringSelectMenu() && interaction.customId === 'approve_channel_select') {
      await interaction.deferReply({ ephemeral: true });
      const state = ticketMap.get(interaction.channel.id);
      if (!state?.jobData) return interaction.editReply({ content: 'Job info not found.' });
      if (state?.denied) return interaction.editReply({ content: 'This ticket has been denied and cannot be approved.' });

      const postChannels = [];
      if (interaction.values.includes('modeling')) postChannels.push(MODELING_CHANNEL);
      if (interaction.values.includes('scripting')) postChannels.push(SCRIPTING_CHANNEL);

      for (const chId of postChannels) {
        const ch = await safeFetchChannel(chId);
        if (ch?.isTextBased()) {
          await ch.send(
            `📌 **New Job Posted**\n**Title:** ${state.jobData.jobTitle}\n**Payment:** ${state.jobData.payment}\n**Developers Needed:** ${state.jobData.numDevs}\n**Deadline:** ${state.jobData.deadline}\nFrom Ticket: ${interaction.channel.name}`
          );
        }
      }

      try {
        const msg = await interaction.channel.messages.fetch(state.messageId);
        const row = msg.components[0];
        row.components.forEach(c => c.setDisabled(true));
        await msg.edit({ components: [row] });
      } catch {}

      ticketMap.set(interaction.channel.id, { ...state, approved: true });
      await interaction.editReply({ content: 'Job posted successfully.' });
    }

  } catch (err) {
    console.error('Interaction error:', err);
    if (interaction.deferred || interaction.replied) {
      interaction.followUp({ content: 'Error occurred.', ephemeral: true }).catch(() => {});
    } else {
      interaction.reply({ content: 'Error occurred.', ephemeral: true }).catch(() => {});
    }
  }
});

// ==========================
// LOGIN
// ==========================
client.login(process.env.BOT_TOKEN);
