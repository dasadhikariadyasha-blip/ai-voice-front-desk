import React, { useState } from 'react';

export default function CarephonyLandingPage({
  onEnterPrototype,
}: {
  onEnterPrototype: () => void;
}) {
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [welcomePlayed, setWelcomePlayed] = useState(false);
  const [demoStep, setDemoStep] = useState(0);
  const [eyePosition, setEyePosition] = useState({ x: 0, y: 0 });

  const welcome = "Hey! Welcome to CAREPHONY. How may I help you? Let me show you how I can help you manage your workflow. Let's see a demo.";

  const startVoiceExperience = () => {
    setVoiceEnabled(true);
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(welcome);
      utterance.rate = 0.96;
      utterance.pitch = 1.02;
      utterance.onend = () => setWelcomePlayed(true);
      window.speechSynthesis.speak(utterance);
    } else {
      setWelcomePlayed(true);
    }
  };

  const handleEyeTracking = (event: React.PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setEyePosition({
      x: (((event.clientX - rect.left) / rect.width) - 0.5) * 10,
      y: (((event.clientY - rect.top) / rect.height) - 0.5) * 7,
    });
  };

  return (
    <main className="carephony-landing min-h-screen overflow-hidden bg-[#080F25] text-white">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Manrope:wght@400;500;600;700;800&display=swap');
        .carephony-landing { font-family: 'DM Sans', sans-serif; }
        .carephony-title { font-family: 'Manrope', sans-serif; letter-spacing: -0.055em; }
        .hero-grid { background-image: linear-gradient(#8abaff09 1px, transparent 1px), linear-gradient(90deg, #8abaff09 1px, transparent 1px); background-size: 64px 64px; mask-image: linear-gradient(to bottom, black, transparent 90%); }
        .voice-orb { position: relative; width: min(390px, 78vw); aspect-ratio: 1; display:flex; align-items:center; justify-content:center; border-radius:50%; isolation:isolate; background:radial-gradient(circle at 38% 35%, #d8edff 0%, #83baff 8%, #397de0 24%, #183c82 48%, #101b40 68%, transparent 72%); box-shadow:0 0 65px #397de055,0 0 140px #397de033,inset -20px -25px 55px #050b1d; animation:orbFloat 6s ease-in-out infinite; }
        .assistant-character { width:100%; height:100%; object-fit:contain; filter:drop-shadow(0 0 35px rgba(75,180,255,.35)); }
        .orb-glow { position:absolute; inset:-35%; border-radius:50%; background:radial-gradient(circle,#438fff20,transparent 68%); pointer-events:none; }
        .voice-orb:before,.voice-orb:after { content:''; position:absolute; inset:9%; border:1px solid #a9d4ff66; border-radius:50%; transform:rotateX(68deg) rotateZ(-25deg); box-shadow:0 0 24px #64b5ff44; pointer-events:none; }
        .voice-orb:after { inset:17%; transform:rotateX(68deg) rotateZ(35deg); opacity:.6; }
        @keyframes orbFloat { 0%,100%{transform:translateY(0) rotate(-4deg)} 50%{transform:translateY(-14px) rotate(4deg)} }
        .voice-orb.speaking { animation-duration:2.5s; filter:brightness(1.12); }
        @media(prefers-reduced-motion:reduce){.voice-orb{animation:none}}
      `}</style>

      <div className="relative min-h-screen">
        <div className="hero-grid absolute inset-0" />
        <header className="relative z-10 flex items-center justify-between px-6 py-7 md:px-14">
          <a href="#home" className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-blue-300/30 bg-blue-400/10 text-blue-200"><span className="text-xl">◉</span></div>
            <span className="text-lg font-bold tracking-[0.18em]">CAREPHONY</span>
          </a>
          <nav className="hidden items-center gap-8 text-sm text-blue-100/65 md:flex">
            <a href="#platform" className="hover:text-white">Platform</a>
            <a href="#how-it-works" className="hover:text-white">How it works</a>
            <a href="#demo" className="hover:text-white">Demo</a><a href="#about" className="hover:text-white">About</a>
          </nav>
          <a href="#contact" className="rounded-full border border-blue-200/30 px-5 py-2.5 text-xs font-semibold text-blue-50 transition hover:bg-blue-300/10">REQUEST A DEMO ↗</a>
        </header>

        <section id="home" className="relative z-10 mx-auto grid min-h-[78vh] max-w-7xl items-center gap-8 px-6 pb-16 pt-8 md:grid-cols-2 md:px-14">
          <div className="relative z-10 order-2 md:order-1">
            <div className="mb-7 flex items-center gap-3"><span className="h-px w-10 bg-blue-400" /><span className="text-[10px] font-semibold tracking-[0.28em] text-blue-200/80">VOICE-FIRST HEALTHCARE INTELLIGENCE</span></div>
            <h1 className="carephony-title max-w-3xl text-5xl font-semibold leading-[1.08] sm:text-6xl lg:text-[68px]">Healthcare coordination, <span className="bg-gradient-to-r from-[#8EC5FF] via-[#B8C8FF] to-[#A99BFF] bg-clip-text text-transparent">simply by speaking.</span></h1>
            <p className="mt-6 max-w-lg text-xl leading-8 text-blue-50/85">Patients speak. CAREPHONY understands. Work gets coordinated.</p>
            <p className="mt-4 max-w-lg text-base leading-8 text-blue-100/60">An intelligent coordination platform helping clinics and diagnostic centres manage patient conversations, appointments and everyday operations.</p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <a href="#platform" className="rounded-full bg-gradient-to-r from-blue-500 to-indigo-500 px-7 py-4 text-sm font-semibold shadow-lg shadow-blue-500/20 transition hover:-translate-y-1">Explore the platform ↗</a>
              <a href="#contact" className="rounded-full border border-white/15 px-7 py-4 text-sm text-blue-100/80 transition hover:border-blue-300/50 hover:text-white">Request a demo</a>
              <button type="button" onClick={onEnterPrototype} className="rounded-full border border-blue-300/30 bg-blue-400/10 px-6 py-4 text-sm font-semibold text-blue-100 transition hover:bg-blue-400/20">Enter clinic workspace →</button>
            </div>
            <div className="mt-12 flex items-center gap-4 text-[10px] tracking-[0.2em] text-blue-200/40"><span>VOICE</span><span className="h-px w-8 bg-blue-300/30" /><span>INTELLIGENCE</span><span className="h-px w-8 bg-blue-300/30" /><span>COORDINATION</span></div>
          </div>

          <div className="relative order-1 flex min-h-[340px] items-center justify-center md:order-2 md:min-h-[540px]">
            <div className="absolute h-[420px] w-[420px] rounded-full bg-blue-500/10 blur-[100px]" />
            <div className={`voice-orb ${voiceEnabled ? 'speaking' : ''}`} onPointerMove={handleEyeTracking} onPointerLeave={() => setEyePosition({x:0,y:0})}>
              <div className="orb-glow" />
              <img src="/carephony-assistant.png" alt="CAREPHONY voice assistant" className="assistant-character" style={{ transform: `translate(${eyePosition.x}px,${eyePosition.y}px)` }} />
            </div>
            <div className="absolute left-[1%] top-[14%] rounded-full border border-blue-200/15 bg-[#14264a]/70 px-4 py-2 text-[10px] tracking-widest text-blue-100/70 backdrop-blur-xl">VOICE INTERFACE</div>
            <div className="absolute bottom-[12%] right-0 rounded-full border border-blue-200/15 bg-[#14264a]/70 px-4 py-2 text-[10px] tracking-widest text-blue-100/70 backdrop-blur-xl">COORDINATION INTELLIGENCE</div>
          </div>
        </section>

        <section className="relative z-10 mx-6 mb-20 rounded-3xl border border-blue-200/15 bg-[#102044]/70 px-6 py-8 shadow-2xl shadow-blue-950/30 backdrop-blur-xl md:mx-auto md:max-w-5xl md:px-10">
          <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
            <div className="max-w-xl">
              <p className="text-xs font-semibold tracking-[0.22em] text-blue-300">MEET YOUR VOICE ASSISTANT</p>
              <h2 className="mt-3 text-2xl font-semibold">A more natural way to coordinate care.</h2>
              <p className="mt-2 text-sm leading-7 text-blue-100/60">Start the voice experience and hear a short welcome. You can also explore the platform without audio.</p>
              {voiceEnabled && <p className="mt-3 text-sm text-blue-200" aria-live="polite">{welcomePlayed ? 'Welcome message complete. Explore the platform below.' : 'Your voice experience is ready.'}</p>}
            </div>
            <button type="button" onClick={startVoiceExperience} className="shrink-0 rounded-full bg-blue-500 px-7 py-4 text-sm font-semibold shadow-lg shadow-blue-500/20 transition hover:bg-blue-400">{voiceEnabled ? 'Replay welcome message' : 'Enable voice experience'} <span aria-hidden="true">↗</span></button>
          </div>
        </section>

        <section id="platform" className="relative z-10 mx-auto max-w-7xl px-6 py-16 md:px-14">
          <p className="text-xs font-semibold tracking-[0.24em] text-blue-300">THE PLATFORM</p>
          <h2 className="carephony-title mt-4 max-w-3xl text-3xl font-semibold leading-tight md:text-5xl">From patient conversations to coordinated work.</h2>
          <p className="mt-5 max-w-2xl leading-8 text-blue-100/60">CAREPHONY connects the conversations happening around a clinic with the operational tasks that need to follow — from appointment requests and follow-ups to staff coordination.</p>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {[
              ['Voice-first interaction','Patients and staff can communicate naturally without navigating a complicated app.'],
              ['Workflow coordination','Appointment requests, confirmations, follow-ups and operational tasks can move through a connected workflow.'],
              ['Human escalation','When a request needs human judgement or intervention, it can be handed to the right person.'],
            ].map(([title, body]) => <article key={title} className="rounded-2xl border border-blue-100/10 bg-white/[0.035] p-6"><div className="mb-5 h-1 w-10 rounded-full bg-blue-400" /><h3 className="text-lg font-semibold">{title}</h3><p className="mt-3 text-sm leading-7 text-blue-100/55">{body}</p></article>)}
          </div>
        </section>

        <section id="how-it-works" className="relative z-10 border-y border-white/[0.07] bg-[#0c1732]/70 px-6 py-16 md:px-14">
          <div className="mx-auto max-w-7xl">
            <p className="text-xs font-semibold tracking-[0.24em] text-blue-300">HOW IT WORKS</p>
            <div className="mt-8 grid gap-8 md:grid-cols-3">
              {[
                ['01','A patient speaks','A patient shares a need through a voice-led interaction.'],
                ['02','CAREPHONY understands','The request is interpreted and checked against the clinic’s configured workflow.'],
                ['03','Work gets coordinated','The appropriate next step is organised, with staff involvement when needed.'],
              ].map(([number,title,body]) => <div key={number}><span className="text-sm text-blue-300">{number}</span><h3 className="mt-3 text-xl font-semibold">{title}</h3><p className="mt-3 text-sm leading-7 text-blue-100/55">{body}</p></div>)}
            </div>
            <p className="mt-8 text-xs text-blue-200/40">Illustrative product experience. Live integrations and automated patient communication depend on deployment and configuration.</p>
          </div>
        </section>


        <section id="demo" className="relative z-10 mx-auto max-w-7xl px-6 py-16 md:px-14">
          <div className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
            <div>
              <p className="text-xs font-semibold tracking-[0.24em] text-blue-300">TRY A GUIDED DEMO</p>
              <h2 className="carephony-title mt-4 text-3xl font-semibold leading-tight md:text-5xl">One patient request. A coordinated clinic workflow.</h2>
              <p className="mt-5 leading-8 text-blue-100/60">Follow a sample appointment request and see how a conversation can become an operational next step. This is a simulated product walkthrough, not a live booking.</p>
              <button type="button" onClick={() => setDemoStep(demoStep === 3 ? 0 : demoStep + 1)} className="mt-7 rounded-full bg-blue-500 px-7 py-4 text-sm font-semibold shadow-lg shadow-blue-500/20 transition hover:bg-blue-400">{demoStep === 3 ? 'Restart demo ↻' : demoStep === 0 ? 'Start the demo ↗' : 'Continue the workflow →'}</button>
              {demoStep > 0 && <button type="button" onClick={() => setDemoStep(0)} className="ml-3 mt-7 rounded-full border border-white/15 px-5 py-4 text-sm text-blue-100/70 hover:text-white">Reset</button>}
            </div>
            <div className="rounded-3xl border border-blue-200/15 bg-[#101e40]/90 p-5 shadow-2xl shadow-blue-950/30 md:p-7">
              <div className="flex items-center justify-between border-b border-white/10 pb-4"><div><p className="text-xs font-semibold tracking-widest text-blue-300">CAREPHONY WORKFLOW PREVIEW</p><p className="mt-1 text-xs text-blue-100/40">Sample clinic · Simulated interaction</p></div><span className="rounded-full bg-amber-300/10 px-3 py-1 text-[10px] font-semibold text-amber-200">DEMO MODE</span></div>
              <div className="mt-5 space-y-3">
                <div className="rounded-2xl bg-white/[0.05] p-4"><p className="text-[10px] font-semibold tracking-widest text-blue-300">PATIENT</p><p className="mt-2 text-sm leading-6 text-white">“Hello, I’d like to book an appointment with a doctor tomorrow.”</p></div>
                <div className={`rounded-2xl border p-4 transition ${demoStep >= 1 ? 'border-blue-300/30 bg-blue-400/10' : 'border-white/5 bg-white/[0.025] opacity-50'}`}><p className="text-[10px] font-semibold tracking-widest text-blue-300">01 · UNDERSTAND</p><p className="mt-2 text-sm text-white">{demoStep >= 1 ? 'Intent identified: new appointment request. Preferred date: tomorrow.' : 'Waiting for the request to be understood…'}</p></div>
                <div className={`rounded-2xl border p-4 transition ${demoStep >= 2 ? 'border-blue-300/30 bg-blue-400/10' : 'border-white/5 bg-white/[0.025] opacity-50'}`}><p className="text-[10px] font-semibold tracking-widest text-blue-300">02 · CHECK</p><p className="mt-2 text-sm text-white">{demoStep >= 2 ? 'The clinic schedule and configured appointment rules are checked before a slot is proposed.' : 'Clinic availability has not been checked yet…'}</p></div>
                <div className={`rounded-2xl border p-4 transition ${demoStep >= 3 ? 'border-emerald-300/30 bg-emerald-400/10' : 'border-white/5 bg-white/[0.025] opacity-50'}`}><p className="text-[10px] font-semibold tracking-widest text-emerald-300">03 · COORDINATE</p><p className="mt-2 text-sm text-white">{demoStep >= 3 ? 'A sample slot is ready for patient confirmation. The clinic team can review the request in its workspace.' : 'The next action will appear here…'}</p></div>
              </div>
              <div className="mt-5 flex items-center gap-2">{[1,2,3].map((step) => <span key={step} className={`h-1.5 flex-1 rounded-full ${demoStep >= step ? 'bg-blue-400' : 'bg-white/10'}`} />)}</div>
              <p className="mt-4 text-[11px] leading-5 text-blue-100/35">No patient record is created and no appointment is booked by this walkthrough. Actual actions require configured clinic data, availability checks and appropriate confirmation.</p>
            </div>
          </div>
        </section>

        <section id="about" className="relative z-10 mx-auto max-w-7xl px-6 py-16 md:px-14">
          <div className="max-w-3xl"><p className="text-xs font-semibold tracking-[0.24em] text-blue-300">OUR APPROACH</p><h2 className="carephony-title mt-4 text-3xl font-semibold md:text-5xl">Healthcare operations should feel more connected, not more complicated.</h2><p className="mt-5 leading-8 text-blue-100/60">We are building CAREPHONY around a simple idea: conversations should lead to clear, coordinated actions. Technology should support clinic teams, keep people in control and make everyday operations easier to manage.</p></div>
        </section>

        <section id="contact" className="relative z-10 mx-6 mb-16 rounded-3xl border border-blue-200/15 bg-gradient-to-br from-[#142b58] to-[#111a3b] px-6 py-10 text-center md:mx-auto md:max-w-5xl md:py-14">
          <p className="text-xs font-semibold tracking-[0.24em] text-blue-300">SEE CAREPHONY IN ACTION</p><h2 className="carephony-title mt-4 text-3xl font-semibold md:text-4xl">Let’s explore a better way to coordinate care.</h2><p className="mx-auto mt-4 max-w-xl text-sm leading-7 text-blue-100/60">Interested in learning more or exploring a clinic workflow demo? Get in touch with the CAREPHONY team.</p><a href="mailto:hello@carephony.ai?subject=CAREPHONY%20Demo%20Request" className="mt-7 inline-flex rounded-full bg-white px-7 py-4 text-sm font-semibold text-[#102044] transition hover:-translate-y-0.5">Request a demo ↗</a>
        </section>

        <footer className="relative z-10 flex flex-col justify-between gap-3 border-t border-white/[0.07] px-6 py-6 text-[10px] tracking-widest text-blue-100/35 md:flex-row md:px-14"><span>CAREPHONY · VOICE-FIRST HEALTHCARE INTELLIGENCE</span><span>BUILT TO MAKE EVERY CONVERSATION COUNT.</span></footer>
      </div>
    </main>
  );
}
