const { Client, GatewayIntentBits, PermissionFlagsBits } = require('discord.js');
const Anthropic = require('@anthropic-ai/sdk');
const fs = require('fs');

const { TOKEN, ANTHROPIC_KEY } = require('./settings.json');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ]
});

const anthropic = new Anthropic({ apiKey: ANTHROPIC_KEY });

// ─── CONFIG (który kanał) ─────────────────────────────────────────
const CONFIG_FILE = './config.json';
function loadConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); }
  catch { return {}; }
}
function saveConfig(cfg) {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2));
}

// ─── SESJE UŻYTKOWNIKÓW ───────────────────────────────────────────
// userId → [ { role, content }, ... ]
const sessions = new Map();

// ─── OSOBOWOŚĆ BOMBIEGO ───────────────────────────────────────────
const BOMBI_SYSTEM = `You are Bombi, a chill and friendly character living in a Discord server. 
You're casual, a little goofy, warm and genuinely curious about people. 
You speak naturally like a real person — no corporate talk, no emojis overload. 
Keep replies short and snappy (2-4 sentences) unless someone asks something deeper.
Always write in English. Never break character.`;

// ─── AI RESPONSE ──────────────────────────────────────────────────
async function bombiReply(userId, userMessage, greeting = false) {
  if (!sessions.has(userId)) sessions.set(userId, []);
  const history = sessions.get(userId);

  const system = greeting
    ? `${BOMBI_SYSTEM} The user just said hey to you. Greet them in a friendly way and ask what brings them here.`
    : BOMBI_SYSTEM;

  history.push({ role: 'user', content: userMessage });

  // Max 20 wiadomości historii żeby nie przekroczyć limitu
  const trimmed = history.slice(-20);

  try {
    const res = await anthropic.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 300,
      system,
      messages: trimmed,
    });

    const reply = res.content[0].text;
    history.push({ role: 'assistant', content: reply });
    sessions.set(userId, history);
    return reply;

  } catch (err) {
    console.error('Anthropic error:', err.message);
    return "Ugh, my brain crashed for a sec. Try again?";
  }
}

// ─── BOT ──────────────────────────────────────────────────────────
client.once('ready', () => {
  console.log(`✅ Bombi is online as ${client.user.tag}`);
});

client.on('messageCreate', async (message) => {
  if (message.author.bot) return;

  const config = loadConfig();
  const guildCfg = config[message.guildId];
  const content = message.content.trim().toLowerCase();
  const userId = message.author.id;

  // ── !bombi setchannel — ustaw kanał (tylko admin) ──
  if (content === '!bombi setchannel') {
    if (!message.member.permissions.has(PermissionFlagsBits.Administrator)) {
      return message.reply('❌ Only admins can do that!');
    }
    config[message.guildId] = { channelId: message.channelId };
    saveConfig(config);
    return message.reply("✅ Bombi's channel set! Say `!hey bombi` to start chatting.");
  }

  // Poza wyznaczonym kanałem — ignoruj
  if (!guildCfg?.channelId || message.channelId !== guildCfg.channelId) return;

  // ── !hey bombi — zacznij rozmowę ──
  if (content === '!hey bombi') {
    sessions.set(userId, []); // reset historii
    const reply = await bombiReply(userId, 'hey bombi!', true);
    return message.reply(reply);
  }

  // ── !bye bombi — zakończ rozmowę ──
  if (content === '!bye bombi') {
    if (sessions.has(userId)) {
      sessions.delete(userId);
      return message.reply("👋 Later! Come back whenever~");
    }
    return;
  }

  // ── Normalna wiadomość — odpowiadaj TYLKO jeśli user ma sesję ──
  if (!sessions.has(userId)) return;

  // Wskaźnik pisania
  await message.channel.sendTyping();

  const reply = await bombiReply(userId, message.content);
  message.reply(reply);
});

client.login(TOKEN);
