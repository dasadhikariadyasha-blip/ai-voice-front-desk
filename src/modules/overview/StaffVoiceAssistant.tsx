
import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Send, Volume2, VolumeX } from 'lucide-react';
import { useClinic } from '../../context/ClinicContext';
import { TODAY_ISO } from '../../data/seedData';

type SpeechRecognitionResultItem = {
  transcript: string;
};

type SpeechRecognitionEventLike = {
  results: ArrayLike<ArrayLike<SpeechRecognitionResultItem>>;
};

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

type SpeechWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

export function StaffVoiceAssistant() {
  const { state, updateAppointmentStatus } = useClinic();
  const { appointments, patients, branches } = state;

  const [command, setCommand] = useState('');
  const [transcript, setTranscript] = useState('');
  const [response, setResponse] = useState(
    'Hello. I can help you manage today’s appointments using voice commands.'
  );
  const [listening, setListening] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [pendingCancellation, setPendingCancellation] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      window.speechSynthesis?.cancel();
    };
  }, []);

  

const speak = (message: string) => {
  if (!voiceEnabled || !('speechSynthesis' in window)) return;

  const voices = window.speechSynthesis.getVoices();

  const preferredVoice =
    voices.find((voice) =>
      /Microsoft Neerja Online \(Natural\)/i.test(voice.name)
    ) ||
    voices.find((voice) => /Microsoft Zira/i.test(voice.name)) ||
    voices.find((voice) => /Microsoft Heera/i.test(voice.name));

  window.speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(message);

  if (preferredVoice) {
    utterance.voice = preferredVoice;
    utterance.lang = preferredVoice.lang;
  } else {
    utterance.lang = 'en-IN';
  }

  utterance.rate = 0.96;
  utterance.pitch = 1.0;

  window.speechSynthesis.speak(utterance);
};



  const reply = (message: string) => {
    setResponse(message);
    speak(message);
  };

  const normalize = (value: string) =>
    value.toLowerCase().replace(/[?!.,]/g, '').replace(/\s+/g, ' ').trim();

  const processCommand = (rawCommand: string) => {
    const value = normalize(rawCommand);

    if (!value) return;

    setTranscript(rawCommand);

    if (
      value === 'confirm cancellation' ||
      value === 'confirm cancel' ||
      value === 'yes confirm'
    ) {
      if (!pendingCancellation) {
        reply('There is no cancellation waiting for confirmation.');
        return;
      }

      updateAppointmentStatus(pendingCancellation, 'Cancelled');
      setPendingCancellation(null);
      reply('The appointment has been cancelled successfully.');
      return;
    }

    if (value.includes('pending appointments') || value.includes('scheduled appointments')) {
      const pending = appointments.filter(
        (appointment) =>
          appointment.date === TODAY_ISO &&
          appointment.status === 'Scheduled'
      );

      if (pending.length === 0) {
        reply('There are no pending appointments for today.');
        return;
      }

      const details = pending.map((appointment) => {
        const patient = patients.find((item) => item.id === appointment.patientId);
        const branch = branches.find((item) => item.id === appointment.branchId);
        return `${patient?.fullName ?? 'Unknown patient'} at ${appointment.timeSlot}${branch ? `, ${branch.name}` : ''}`;
      });

      reply(
        `There are ${pending.length} pending appointments today. ${details.join('. ')}`
      );
      return;
    }

    const checkInMatch = value.match(/^check in (.+)$/);

    if (checkInMatch) {
      const patientName = checkInMatch[1];
      const matches = patients.filter((patient) =>
        normalize(patient.fullName).includes(patientName)
      );

      if (matches.length !== 1) {
        reply(
          matches.length === 0
            ? `I could not find a patient named ${patientName} in the clinic records.`
            : 'I found more than one matching patient. Please say the full patient name.'
        );
        return;
      }

      const patient = matches[0];
      const patientAppointments = appointments.filter(
        (appointment) =>
          appointment.patientId === patient.id &&
          appointment.date === TODAY_ISO
      );

      if (patientAppointments.length !== 1) {
        reply(
          patientAppointments.length === 0
            ? `There is no appointment for ${patient.fullName} today.`
            : `There are multiple appointments for ${patient.fullName}. Please ask the front desk to select the correct booking.`
        );
        return;
      }

      const appointment = patientAppointments[0];

      if (appointment.status === 'Checked In') {
        reply(`${patient.fullName} is already checked in.`);
        return;
      }

      if (appointment.status !== 'Scheduled') {
        reply(
          `${patient.fullName}'s appointment is currently ${appointment.status}. I cannot check in this appointment.`
        );
        return;
      }

      updateAppointmentStatus(appointment.id, 'Checked In');
      reply(`${patient.fullName} has been checked in successfully.`);
      return;
    }

    const cancelMatch = value.match(
      /^cancel (?:the )?(\d{1,2})(?::(\d{2}))? booking$/
    );

    if (cancelMatch) {
      const hour = cancelMatch[1].padStart(2, '0');
      const minute = cancelMatch[2] ?? '00';
      const requestedTime = `${hour}:${minute}`;

      const matches = appointments.filter(
        (appointment) =>
          appointment.date === TODAY_ISO &&
          appointment.timeSlot.includes(requestedTime) &&
          (appointment.status === 'Scheduled' ||
            appointment.status === 'Checked In')
      );

      if (matches.length === 0) {
        reply(`I could not find an active appointment at ${requestedTime} today.`);
        return;
      }

      if (matches.length > 1) {
        reply(
          `I found multiple bookings at ${requestedTime}. Please specify the patient name or branch.`
        );
        return;
      }

      const appointment = matches[0];
      const patient = patients.find((item) => item.id === appointment.patientId);
      const branch = branches.find((item) => item.id === appointment.branchId);

      setPendingCancellation(appointment.id);
      reply(
        `I found ${patient?.fullName ?? 'a patient'} at ${requestedTime}${branch ? ` at ${branch.name}` : ''}. To confirm, say confirm cancellation.`
      );
      return;
    }

    if (value.includes('missed calls')) {
      reply(
        'The clinic phone call log is not connected to this demo yet, so I cannot verify today’s missed call count.'
      );
      return;
    }

    if (value.includes('help') || value.includes('what can you do')) {
      reply(
        'You can ask me to show today’s pending appointments, check in a patient by name, cancel a booking by time, or ask about missed calls.'
      );
      return;
    }

    reply(
      'I did not recognise that command. Try saying show today’s pending appointments, check in a patient, or cancel the 10:30 booking.'
    );
  };

  const startListening = () => {
    const speechWindow = window as SpeechWindow;
    const Recognition =
      speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;

    if (!Recognition) {
      reply('Voice recognition is not supported in this browser. Please type your command instead.');
      return;
    }

    const recognition = new Recognition();
    recognition.lang = 'en-IN';
    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onresult = (event) => {
      const spokenText = event.results[0]?.[0]?.transcript ?? '';
      setCommand(spokenText);
      processCommand(spokenText);
    };

    recognition.onerror = () => {
      setListening(false);
      setResponse('I could not hear that clearly. Please try again or type your command.');
    };

    recognition.onend = () => setListening(false);

    recognitionRef.current = recognition;
    setListening(true);

    try {
      recognition.start();
    } catch {
      setListening(false);
      setResponse('The microphone could not start. Please try again.');
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <Mic className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                CAREPHONY Staff Voice Assistant
              </h3>
              <p className="text-xs text-slate-500">
                Hands-free clinic operations
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setVoiceEnabled((enabled) => !enabled)}
            className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
            title={voiceEnabled ? 'Mute spoken responses' : 'Enable spoken responses'}
          >
            {voiceEnabled ? (
              <Volume2 className="h-4 w-4" />
            ) : (
              <VolumeX className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={listening ? () => recognitionRef.current?.stop() : startListening}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
          >
            {listening ? (
              <>
                <MicOff className="h-4 w-4" />
                Stop listening
              </>
            ) : (
              <>
                <Mic className="h-4 w-4" />
                Start listening
              </>
            )}
          </button>
        </div>
      </div>

      <div className="mt-5 rounded-xl bg-slate-50 p-4">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
          Assistant response
        </p>
        <p className="mt-2 text-sm leading-6 text-slate-800">{response}</p>

        {transcript && (
          <p className="mt-3 border-t border-slate-200 pt-3 text-xs text-slate-500">
            <span className="font-semibold">Last command:</span> {transcript}
          </p>
        )}

        {listening && (
          <p className="mt-3 flex items-center gap-2 text-xs font-medium text-teal-700">
            <span className="h-2 w-2 animate-pulse rounded-full bg-teal-500" />
            Listening for your command…
          </p>
        )}
      </div>

      <form
        className="mt-4 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          processCommand(command);
          setCommand('');
        }}
      >
        <input
          value={command}
          onChange={(event) => setCommand(event.target.value)}
          placeholder="Or type: Show today's pending appointments"
          className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
        />
        <button
          type="submit"
          disabled={!command.trim()}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>

      <p className="mt-3 text-xs text-slate-400">
        Demo mode · Appointment actions update clinic records. Missed-call data
        requires a connected phone system. Cancellation requires verbal confirmation.
      </p>
    </section>
  );
}
