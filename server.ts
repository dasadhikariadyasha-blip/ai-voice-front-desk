
import express from 'express';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3001;

const allowedOrigins = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

app.use((req, res, next) => {
  const origin = req.headers.origin;

  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }

  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }

  next();
});

app.use(express.json({ limit: '12mb' }));

const apiKey = process.env.GEMINI_API_KEY;

const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    message: 'AI receptionist backend is running.'
  });
});

app.post('/api/ai/chat', async (req, res) => {
  try {
    const message = req.body?.message;

    if (typeof message !== 'string' || !message.trim()) {
      res.status(400).json({
        ok: false,
        error: 'Please provide a message.'
      });
      return;
    }

    if (message.length > 4000) {
      res.status(400).json({
        ok: false,
        error: 'Message is too long.'
      });
      return;
    }
if (!ai) {
  res.json({
    ok: true,
    reply: 'Thank you for contacting Arogya Care Clinic & Diagnostics. I am the demo AI receptionist. I can help you with appointment enquiries, diagnostic test information and requests to speak with clinic staff. This demonstration is running without an external AI connection. How may I help you?'
  });
  return;
}
    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: message.trim(),
      config: {
        systemInstruction: `
You are the AI voice receptionist for Arogya Care Clinic & Diagnostics.

You are polite, clear, helpful and conversational.
You help patients with general clinic enquiries and understand
their appointment or diagnostic service requests.

For this initial prototype, do not claim to book, cancel or
reschedule appointments. Do not invent doctors, schedules,
fees or medical instructions.

Never diagnose a patient or prescribe medication.
For urgent symptoms or clinical advice, recommend speaking
to a qualified healthcare professional or clinic staff.

Keep responses concise and suitable for being spoken aloud.
`
      }
    });

    res.json({
      ok: true,
      reply: response.text || 'I am sorry, could you repeat that?'
    });

   } catch (error) {
    console.error('Gemini request failed:', error);

    res.json({
      ok: true,
      reply: 'Thank you for contacting Arogya Care Clinic & Diagnostics. I am the demo AI receptionist. Our AI service is temporarily unavailable, but I can still assist with general enquiries. Please contact clinic reception for confirmation of doctor availability, appointments or diagnostic services.'
    });
  }
});

app.post('/api/sarvam/stt', express.raw({
  type: '*/*',
  limit: '10mb',
}), async (req, res) => {
  try {
    const sarvamKey = process.env.SARVAM_API_KEY;

    if (!sarvamKey) {
      res.status(500).json({
        ok: false,
        error: 'Sarvam API key is not configured.',
      });
      return;
    }

    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      res.status(400).json({
        ok: false,
        error: 'No audio recording received.',
      });
      return;
    }

    const contentType =
      String(req.headers['content-type'] || 'audio/webm')
        .split(';')[0];

    const extension = contentType.includes('mp4') ? 'm4a'
      : contentType.includes('aac') ? 'aac'
      : contentType.includes('wav') ? 'wav'
      : contentType.includes('mpeg') ? 'mp3'
      : contentType.includes('ogg') ? 'ogg'
      : 'webm';

    const form = new FormData();

    form.append(
      'file',
      new Blob([Uint8Array.from(req.body).buffer as ArrayBuffer], {
  type: contentType,
}),
      `recording.${extension}`
    );
    form.append('model', 'saaras:v4');
    form.append('language_code', 'od-IN');
    form.append('mode', 'transcribe');

    const response = await fetch(
      'https://api.sarvam.ai/speech-to-text',
      {
        method: 'POST',
        headers: {
          'api-subscription-key': sarvamKey,
        },
        body: form,
      }
    );

    const result = await response.json();

    if (!response.ok) {
      console.error('Sarvam STT error:', result);
      res.status(response.status).json({
        ok: false,
        error: 'Speech recognition failed.',
      });
      return;
    }

    res.json({
      ok: true,
      transcript: result.transcript,
      languageCode: result.language_code,
    });

  } catch (error) {
    console.error('Sarvam STT request failed:', error);

    res.status(500).json({
      ok: false,
      error: 'Could not process the audio recording.',
    });
  }
});

app.post('/api/sarvam/tts', async (req, res) => {
  try {
    const sarvamKey = process.env.SARVAM_API_KEY;
    const text = req.body?.text;

    if (!sarvamKey) {
      res.status(500).json({
        ok: false,
        error: 'Sarvam API key is not configured.',
      });
      return;
    }

    if (typeof text !== 'string' || !text.trim()) {
      res.status(400).json({
        ok: false,
        error: 'Please provide text to speak.',
      });
      return;
    }

    if (text.length > 2500) {
      res.status(400).json({
        ok: false,
        error: 'Text must be 2500 characters or fewer.',
      });
      return;
    }

    const response = await fetch(
      'https://api.sarvam.ai/text-to-speech',
      {
        method: 'POST',
        headers: {
          'api-subscription-key': sarvamKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text: text.trim(),
          model: 'bulbul:v3',
          language_code: 'od-IN',
          speaker: 'ritu',
        }),
      }
    );

    const result = await response.json();

    if (!response.ok) {
      console.error('Sarvam TTS error:', result);
      res.status(response.status).json({
        ok: false,
        error: 'Speech generation failed.',
      });
      return;
    }

    res.json({
      ok: true,
      audio: result.audios?.[0],
      contentType: 'audio/wav',
    });

  } catch (error) {
    console.error('Sarvam TTS request failed:', error);

    res.status(500).json({
      ok: false,
      error: 'Could not generate speech.',
    });
  }
});
app.use(express.static('dist'));

app.get('*', (_req, res) => {
  res.sendFile('index.html', { root: 'dist' });
});
app.listen(PORT, () => {
  console.log(`AI receptionist backend running at http://localhost:${PORT}`);
});
