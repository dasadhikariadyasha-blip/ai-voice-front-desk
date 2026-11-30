
import React, { useState } from 'react';
export default function CarephonyLandingPage({
  onEnterPrototype,
}: {
  onEnterPrototype: () => void;
}) {
  const [eyePosition, setEyePosition] = useState({ x: 0, y: 0 });

  const handleEyeTracking = (event: React.PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();

    const x = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
    const y = ((event.clientY - rect.top) / rect.height - 0.5) * 2;

    setEyePosition({
      x: x * 7,
      y: y * 5,
    });
  };

  return (
    <main className="carephony-landing min-h-screen overflow-hidden bg-[#080F25] text-white">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Manrope:wght@400;500;600;700;800&display=swap');

        .carephony-landing {
          font-family: 'DM Sans', sans-serif;
        }

        .carephony-title {
          font-family: 'Manrope', sans-serif;
          letter-spacing: -0.065em;
        }

                .voice-orb {
          position: relative;
          width: min(420px, 85vw);
          aspect-ratio: 1;
          display: flex;
          align-items: center;
          justify-content: center;
          margin: 0 auto;
          border-radius: 50%;
          isolation: isolate;
          background: radial-gradient(
            circle at 38% 35%,
            #d8edff 0%,
            #83baff 8%,
            #397de0 24%,
            #183c82 48%,
            #101b40 68%,
            transparent 72%
          );
          box-shadow: 0 0 65px #397de055, 0 0 140px #397de033,
            inset -20px -25px 55px #050b1d;
          animation: orbFloat 6s ease-in-out infinite;
        }

        .assistant-character {
          position: relative;
          z-index: 2;
          width: 115%;
          height: 115%;
          object-fit: contain;
          filter: drop-shadow(0 0 35px rgba(75, 180, 255, 0.35));
          animation: assistant-float 5s ease-in-out infinite;
        }

        @keyframes assistant-float {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-12px); }
        }

        .voice-orb::before,
        .voice-orb::after {
          content: '';
          position: absolute;
          inset: 9%;
          border: 1px solid #a9d4ff66;
          border-radius: 50%;
          transform: rotateX(68deg) rotateZ(-25deg);
          box-shadow: 0 0 24px #64b5ff44;
          pointer-events: none;
        }
        .assistant-face {
          position: relative;
          width: min(390px, 78vw);
          aspect-ratio: 1170 / 1300;
          z-index: 2;
        }

        .assistant-face .assistant-character {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          object-fit: contain;
          animation: none;
          filter: drop-shadow(0 0 35px rgba(75, 180, 255, 0.35));
        }

        .assistant-pupil {
          position: absolute;
          width: 4.5%;
          aspect-ratio: 1;
          border-radius: 50%;
          background: radial-gradient(
            circle at 35% 30%,
            #9a603c 0%,
            #66351e 35%,
            #21120e 72%,
            #08070b 100%
          );
          box-shadow:
            inset 0 0 3px #08070b,
            0 0 2px rgba(0, 0, 0, 0.5);
          z-index: 3;
          pointer-events: none;
          transition: transform 90ms ease-out;
        }

        .left-pupil {
          left: 50.5%;
          top: 29.7%;
        }

        .right-pupil {
          left: 63.8%;
          top: 31.5%;
        }
        .voice-orb::after {
          inset: 17%;
          transform: rotateX(68deg) rotateZ(35deg);
          opacity: 0.6;
        }
        .orb-ring {
          position: absolute;
          inset: -14%;
          border: 1px solid #8ac5ff22;
          border-radius: 50%;
          transform: rotateY(65deg);
          animation: ringRotate 22s linear infinite;
        }

        .orb-core {
          position: absolute;
          inset: 35%;
          border-radius: 50%;
          background: #e4f4ff;
          filter: blur(22px);
          opacity: .65;
          animation: corePulse 3s ease-in-out infinite;
        }

        .orb-glow {
          position: absolute;
          inset: -35%;
          border-radius: 50%;
          background: radial-gradient(circle, #438fff20, transparent 68%);
          pointer-events: none;
        }

        .hero-grid {
          background-image:
            linear-gradient(#8abaff09 1px, transparent 1px),
            linear-gradient(90deg, #8abaff09 1px, transparent 1px);
          background-size: 64px 64px;
          mask-image: linear-gradient(to bottom, black, transparent 90%);
        }

        @keyframes orbFloat {
          0%, 100% { transform: translateY(0) rotate(-4deg); }
          50% { transform: translateY(-16px) rotate(4deg); }
        }

        @keyframes ringRotate {
          to { transform: rotateX(72deg) rotateZ(408deg); }
        }

        @keyframes corePulse {
          0%, 100% { transform: scale(.8); opacity: .45; }
          50% { transform: scale(1.2); opacity: .8; }
        }

        @media (prefers-reduced-motion: reduce) {
          .voice-orb, .orb-ring, .orb-core, .voice-orb::after {
            animation: none;
          }
        }
      `}</style>

      <div className="relative min-h-screen">
        <div className="hero-grid absolute inset-0" />

        <header className="relative z-10 flex items-center justify-between px-6 py-7 md:px-14">
          <a href="#" className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-blue-300/30 bg-blue-400/10 text-blue-200">
              <span className="text-xl">◉</span>
            </div>
            <span className="text-lg font-bold tracking-[0.18em]">
              CAREPHONY
            </span>
          </a>

          <nav className="hidden items-center gap-9 text-sm text-blue-100/65 md:flex">
            <a href="#intelligence" className="transition hover:text-white">Technology</a>
            <a href="#experience" className="transition hover:text-white">Experience</a>
            <a href="#vision" className="transition hover:text-white">Vision</a>
          </nav>

          <a
            href="#experience"
            className="rounded-full border border-blue-200/30 px-5 py-2.5 text-xs font-semibold tracking-wide text-blue-50 transition hover:bg-blue-300/10"
          >
            EXPLORE CAREPHONY ↗
          </a>
        </header>
 
        <section className="relative z-10 mx-auto grid min-h-[82vh] max-w-7xl items-center gap-8 px-6 pb-20 pt-12 md:grid-cols-2 md:px-14">
          <div className="relative z-10 order-2 md:order-1">
            <div className="mb-8 flex items-center gap-3">
              <span className="h-px w-10 bg-blue-400" />
              <span className="text-[10px] font-semibold tracking-[0.28em] text-blue-200/80">
                THE FUTURE OF HEALTHCARE COMMUNICATION
              </span>
            </div>

            <h1 className="carephony-title max-w-3xl text-5xl font-semibold leading-[1.08] sm:text-6xl lg:text-[76px]">
              Healthcare
              <br />
              has a <span className="bg-gradient-to-r from-[#8EC5FF] via-[#B8C8FF] to-[#A99BFF] bg-clip-text text-transparent">voice.</span>
              <br />
              We're giving
              <br />
              it intelligence.
            </h1>

            <p className="mt-8 max-w-lg text-base leading-8 text-blue-100/60 md:text-lg">
              Every healthcare conversation carries a need.
              CAREPHONY is building an intelligent voice layer
              to help patients and clinics connect more naturally.
            </p>

            <div className="mt-10 flex flex-wrap items-center gap-4">
              <a
                href="#experience"
                className="rounded-full bg-gradient-to-r from-blue-500 to-indigo-500 px-7 py-4 text-sm font-semibold shadow-lg shadow-blue-500/20 transition hover:-translate-y-1"
              >
                Discover CAREPHONY <span className="ml-2">↗</span>
              </a>

              <a
                href="#intelligence"
                className="rounded-full border border-white/15 px-7 py-4 text-sm text-blue-100/80 transition hover:border-blue-300/50 hover:text-white"
              >
                Explore the vision
              </a>
              <button
  type="button"
  onClick={onEnterPrototype}
  className="rounded-full border border-blue-300/30 bg-blue-400/10 px-7 py-4 text-sm font-semibold text-blue-100 transition hover:bg-blue-400/20"
>
  Enter Prototype →
</button>
            </div>

            <div className="mt-16 flex items-center gap-4 text-[10px] tracking-[0.2em] text-blue-200/40">
              <span>VOICE</span>
              <span className="h-px w-8 bg-blue-300/30" />
              <span>INTELLIGENCE</span>
              <span className="h-px w-8 bg-blue-300/30" />
              <span>HEALTHCARE</span>
            </div>
          </div>

          <div className="relative order-1 flex min-h-[360px] items-center justify-center md:order-2 md:min-h-[570px]">
            <div className="absolute h-[420px] w-[420px] rounded-full bg-blue-500/10 blur-[100px]" />

            <div
  className="voice-orb"
  onPointerMove={handleEyeTracking}
  onPointerLeave={() => setEyePosition({ x: 0, y: 0 })}
>
  <div className="orb-glow" />

  <div className="assistant-face">
  <img
    src="/carephony-assistant.png"
    alt="Carephony AI healthcare assistant"
    className="assistant-character"
  />
</div>
</div>

            <div className="absolute left-[4%] top-[18%] rounded-full border border-blue-200/15 bg-[#14264a]/70 px-4 py-2 text-[10px] tracking-widest text-blue-100/70 backdrop-blur-xl">
              VOICE SIGNAL
            </div>

            <div className="absolute bottom-[16%] right-[2%] rounded-full border border-blue-200/15 bg-[#14264a]/70 px-4 py-2 text-[10px] tracking-widest text-blue-100/70 backdrop-blur-xl">
              INTELLIGENCE · 01
            </div>

            <div className="absolute bottom-[5%] left-[12%] h-1.5 w-1.5 rounded-full bg-blue-200 shadow-[0_0_16px_5px_#60a5fa55]" />
            <div className="absolute right-[15%] top-[12%] h-1 w-1 rounded-full bg-violet-200 shadow-[0_0_15px_4px_#a78bfa77]" />
          </div>
        </section>

        <footer className="relative z-10 flex flex-col justify-between gap-3 border-t border-white/[0.07] px-6 py-6 text-[10px] tracking-widest text-blue-100/35 md:flex-row md:px-14">
          <span>CAREPHONY · THE VOICE INTELLIGENCE LAYER</span>
          <span>BUILT TO MAKE EVERY CONVERSATION COUNT.</span>
        </footer>
      </div>
    </main>
  );
}
