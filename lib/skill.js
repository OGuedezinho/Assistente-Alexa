const Alexa = require('ask-sdk-core');

// ====== CONFIG ======
// A chave da API fica numa variavel de ambiente da Vercel (ANTHROPIC_API_KEY), nunca no codigo.
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const MODEL = 'claude-haiku-5-5'; // rapido, pra caber no limite de tempo da Alexa
const MAX_TOKENS = 220;           // resposta curta, porque ela vai ser falada
const MAX_HISTORY = 8;            // quantas mensagens lembrar na mesma conversa

const SYSTEM_PROMPT = `Voce e o assistente pessoal do Guedes, falando atraves de uma Alexa.
Fale em portugues do Brasil, num tom descontraido e direto, como um parceiro.
Suas respostas serao FALADAS em voz alta: use frases curtas, no maximo 3 ou 4 frases.
Nada de markdown, listas, emojis, asteriscos ou links. Se a pergunta for complexa, de o essencial e ofereca aprofundar.
Se nao souber algo, diga que nao sabe em vez de inventar.`;

// ====== CHAMADA AO MODELO ======
async function askModel(history) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500); // Alexa corta perto de 8s

  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: MAX_TOKENS,
        system: SYSTEM_PROMPT,
        messages: history
      }),
      signal: controller.signal
    });

    if (!res.ok) {
      console.error('Erro da API:', res.status, await res.text());
      throw new Error('api_error');
    }

    const data = await res.json();
    const text = (data.content || [])
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join(' ');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

// Limpa o texto pra Alexa falar sem engasgar (SSML + markdown)
function toSpeech(text) {
  return text
    .replace(/[*_`#>]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/&/g, ' e ')
    .replace(/</g, ' ')
    .replace(/>/g, ' ')
    .trim();
}

// ====== HANDLERS ======
const LaunchRequestHandler = {
  canHandle: (h) => Alexa.getRequestType(h.requestEnvelope) === 'LaunchRequest',
  handle(h) {
    const speak = 'Fala, Guedes! Pode mandar sua pergunta.';
    return h.responseBuilder.speak(speak).reprompt('Pode perguntar.').getResponse();
  }
};

const ChatIntentHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    Alexa.getIntentName(h.requestEnvelope) === 'ChatIntent',
  async handle(h) {
    const query = Alexa.getSlotValue(h.requestEnvelope, 'query');
    if (!query) {
      return h.responseBuilder
        .speak('Nao peguei o que voce disse. Fala de novo?')
        .reprompt('Pode repetir a pergunta?')
        .getResponse();
    }

    const attrs = h.attributesManager.getSessionAttributes();
    const history = attrs.history || [];
    history.push({ role: 'user', content: query });

    let answer;
    try {
      answer = await askModel(history.slice(-MAX_HISTORY));
    } catch (e) {
      console.error(e);
      history.pop();
      attrs.history = history;
      h.attributesManager.setSessionAttributes(attrs);
      return h.responseBuilder
        .speak('Deu uma travada aqui pra falar com a IA. Tenta de novo?')
        .reprompt('Quer tentar de novo?')
        .getResponse();
    }

    history.push({ role: 'assistant', content: answer });
    attrs.history = history.slice(-MAX_HISTORY);
    h.attributesManager.setSessionAttributes(attrs);

    return h.responseBuilder
      .speak(toSpeech(answer))
      .reprompt('Mais alguma coisa?')
      .getResponse();
  }
};

const HelpHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    Alexa.getIntentName(h.requestEnvelope) === 'AMAZON.HelpIntent',
  handle: (h) =>
    h.responseBuilder
      .speak('Eu respondo qualquer pergunta. Comece com: pergunta, me explica, ou quero saber, e fala o assunto.')
      .reprompt('O que voce quer saber?')
      .getResponse()
};

const StopHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    ['AMAZON.CancelIntent', 'AMAZON.StopIntent', 'AMAZON.NavigateHomeIntent'].includes(
      Alexa.getIntentName(h.requestEnvelope)
    ),
  handle: (h) => h.responseBuilder.speak('Fechou, Guedes. Até mais!').getResponse()
};

const FallbackHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    Alexa.getIntentName(h.requestEnvelope) === 'AMAZON.FallbackIntent',
  handle: (h) =>
    h.responseBuilder
      .speak('Nao entendi essa. Começa com: pergunta, ou me explica, e fala o assunto.')
      .reprompt('Pode tentar de novo?')
      .getResponse()
};

const SessionEndedHandler = {
  canHandle: (h) => Alexa.getRequestType(h.requestEnvelope) === 'SessionEndedRequest',
  handle: (h) => h.responseBuilder.getResponse()
};

const ErrorHandler = {
  canHandle: () => true,
  handle(h, error) {
    console.error('Erro:', error);
    return h.responseBuilder
      .speak('Deu algum erro aqui. Tenta de novo?')
      .reprompt('Tenta de novo?')
      .getResponse();
  }
};

module.exports = Alexa.SkillBuilders.custom()
  .addRequestHandlers(
    LaunchRequestHandler,
    ChatIntentHandler,
    HelpHandler,
    StopHandler,
    FallbackHandler,
    SessionEndedHandler
  )
  .addErrorHandlers(ErrorHandler)
  .create();
