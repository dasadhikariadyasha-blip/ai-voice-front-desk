
import { useState } from 'react';
import { PhoneCall, Volume2, UserRound, Bot, Stethoscope } from 'lucide-react';
import { useClinic } from '../../context/ClinicContext';

export function PatientCallSimulator() {
  const { state } = useClinic();

  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceError, setVoiceError] = useState('');

  const doctors = state.doctors.filter(
    (doctor) => doctor.status === 'Available'
  );

  const patientQuestion =
    'ନମସ୍କାର। ଆଜି ଡାକ୍ତର କେତେବେଳେ ରହିବେ?';

  const receptionistReply =
    'ନମସ୍କାର! ଆଜି ଆମ କ୍ଲିନିକ୍‌ରେ ଉପଲବ୍ଧ ଡାକ୍ତରଙ୍କ ବିଷୟରେ ମୁଁ ଆପଣଙ୍କୁ ସୂଚନା ଦେଉଛି। ଦୟାକରି କିଛି ସମୟ ଅପେକ୍ଷା କରନ୍ତୁ।';

  const speakOdia = async () => {
    try {
      setVoiceError('');
      setIsSpeaking(true);

      const response = await fetch('/api/sarvam/tts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
        },
        body: JSON.stringify({ text: receptionistReply }),
      });

      const result = await response.json();

      if (!response.ok || !result.ok || !result.audio) {
        throw new Error(result.error || 'Odia speech generation failed.');
      }

      const binary = atob(result.audio);
      const bytes = Uint8Array.from(binary, (char) =>
        char.charCodeAt(0)
      );

      const audioUrl = URL.createObjectURL(
        new Blob([bytes.buffer as ArrayBuffer], {
          type: result.contentType || 'audio/wav',
        })
      );

      const audio = new Audio(audioUrl);

      audio.onended = () => {
        URL.revokeObjectURL(audioUrl);
        setIsSpeaking(false);
      };

      audio.onerror = () => {
        URL.revokeObjectURL(audioUrl);
        setIsSpeaking(false);
        setVoiceError('Could not play the Odia audio.');
      };

      await audio.play();
    } catch (error) {
      console.error('Odia speech error:', error);
      setVoiceError(
        error instanceof Error
          ? error.message
          : 'Could not generate speech.'
      );
      setIsSpeaking(false);
    }
  };

  return (
    <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">

      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
            Patient voice interface · Odia demo
          </p>
          <h2 className="mt-1 text-xl font-semibold text-slate-900">
            CAREPHONY AI Receptionist
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Simulated incoming patient call
          </p>
        </div>

        <div className="rounded-full bg-indigo-50 p-3 text-indigo-600">
          <PhoneCall size={22} />
        </div>
      </div>

      <div className="rounded-xl bg-slate-950 p-5 text-white">
        <div className="flex items-center gap-2 text-sm text-emerald-300">
          <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
          Incoming call · Connected
        </div>

        <div className="mt-5 space-y-5">

          <div className="flex gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-800">
              <UserRound size={20} />
            </div>

            <div className="flex-1 rounded-xl bg-slate-800 p-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
                Patient
              </p>
              <p className="text-base leading-relaxed">
                {patientQuestion}
              </p>
              <p className="mt-2 text-xs text-slate-400">
                Hello. What time will the doctor be available today?
              </p>
            </div>
          </div>

          <div className="flex gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-600">
              <Bot size={20} />
            </div>

            <div className="flex-1 rounded-xl border border-indigo-400/30 bg-indigo-950/60 p-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-indigo-300">
                CAREPHONY AI Receptionist
              </p>

              <p className="text-base leading-relaxed">
                {receptionistReply}
              </p>

              <p className="mt-2 text-xs text-slate-400">
                Hello! I can help you with information about the doctors available at our clinic today. Please hold for a moment.
              </p>

              <button
                onClick={speakOdia}
                disabled={isSpeaking}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-400 disabled:opacity-50"
              >
                <Volume2 size={17} />
                {isSpeaking ? 'Speaking in Odia...' : 'Play Odia response'}
              </button>

              {voiceError && (
                <p className="mt-3 text-xs text-red-300">
                  {voiceError}
                </p>
              )}
            </div>
          </div>

        </div>
      </div>

      <div className="rounded-xl border border-slate-200 p-4">
        <div className="flex items-center gap-2">
          <Stethoscope size={20} className="text-indigo-600" />
          <h3 className="font-semibold text-slate-900">
            Available doctors
          </h3>
        </div>

        <p className="mt-1 text-sm text-slate-500">
          Current availability recorded in the clinic demo.
        </p>

        {doctors.length > 0 ? (
          <div className="mt-4 divide-y divide-slate-100">
            {doctors.map((doctor) => (
              <div
                key={doctor.id}
                className="flex items-center justify-between gap-3 py-3"
              >
                <div>
                  <p className="font-medium text-slate-800">
                    {doctor.name}
                  </p>
                  <p className="text-sm text-slate-500">
                    {doctor.specialization}
                  </p>
                </div>

                <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
                  Available
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
            No doctors are currently marked as available in this demo.
          </p>
        )}
      </div>

      <p className="text-center text-xs text-slate-400">
        Scripted prototype · Live Odia speech recognition and automated booking are under development.
      </p>

    </section>
  );
}
