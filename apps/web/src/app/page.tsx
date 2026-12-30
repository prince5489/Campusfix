import { QrScanner } from "@/components/qr-scanner";
import Link from "next/link";
import {
  Download,
  QrCode,
  Mic,
  Clock,
  ShieldCheck,
  ChartColumn,
  CircleCheck,
  ArrowUpRight,
  ArrowRight,
  Wrench,
  GraduationCap,
  Check,
  MapPin,
} from "lucide-react";
import { Campus } from "@/components/campus";

const features = [
  [QrCode, "QR reporting", "Scan a room code to fill in the building, floor and exact location."],
  [Mic, "Voice reports", "Describe the problem in Hindi or English and review the suggested ticket."],
  [Clock, "Repair deadlines", "Track response times and flag overdue repairs for follow-up."],
  [
    CircleCheck,
    "Verified repairs",
    "Review the technician’s work and reopen a ticket if the problem persists.",
  ],
  [ShieldCheck, "Private records", "Keep reports and attachments with the team at your place."],
  [
    ChartColumn,
    "Repair trends",
    "See which buildings need attention and how quickly issues get fixed.",
  ],
] as const;

export default function LandingPage() {
  return (
    <div className="home">
      <header>
        <div className="wrap top">
          <Link href="/" className="brand">
            <Wrench size={36} />
            CampusFix
          </Link>
          <nav>
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
            <Link href="/public-dashboard">
              Public dashboard <ArrowUpRight size={16} />
            </Link>
          </nav>
          <div className="actions">
            <a
              className="app-download"
              href="/CampusFix.apk"
              download="CampusFix.apk"
              aria-label="Download app for Android (APK, 3.5 MB)"
              title="Download CampusFix for Android (APK, 3.5 MB)"
            >
              <Download size={16} aria-hidden="true" />
              <span>Download app</span>
              <span>Android</span>
            </a>
            <Link href="/login">Log in</Link>
            <Link className="pill dark" href="/register">
              Get started <ArrowUpRight size={18} />
            </Link>
          </div>
        </div>
      </header>
      <main>
        <section className="hero">
          <div className="wrap split">
            <div>
              <div className="eyebrow">
                <GraduationCap size={21} /> Student living
              </div>
              <h1>
                Repairs,
                <br />
                made{" "}
                <span>
                  simple.
                  <svg viewBox="0 0 250 18" aria-hidden>
                    <path
                      d="M3 15Q98 -4 246 10Q139 6 30 16"
                      stroke="#fa5236"
                      fill="#fa5236"
                      strokeWidth="4"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
              </h1>
              <p>
                For PGs, hostels, institutes and shared flats. Report an issue in English or Hindi and track it until it’s fixed.
              </p>
              <div className="ctas">
                <Link href="/register" className="pill lime">
                  Join your place <ArrowRight size={20} />
                </Link>
                <QrScanner />
              </div>
            </div>
            <div className="art">
              <Campus />
              <span className="pin">
                <MapPin size={37} fill="#ff5d43" />
              </span>
              <span className="fixed-label">
                <Check size={26} /> Issue resolved
              </span>
            </div>
          </div>
        </section>
        <section className="wrap block-area" id="features">
          <div className="section-head">
            <h2>CampusFix features</h2>
            <Link href="/public-dashboard">
              View public dashboard <ArrowUpRight size={19} />
            </Link>
          </div>
          <div className="tiles">
            {features.map(([Icon, title, desc]) => (
              <article key={title}>
                <Icon size={48} />
                <h3>{title}</h3>
                <p>{desc}</p>
              </article>
            ))}
          </div>
        </section>
        <section id="how">
          <div className="wrap block-area">
            <h2>How it works</h2>
            <div className="steps">
              {[
                "Join with a code from your owner, warden or institute.",
                "Describe the issue and add your room or a landmark.",
                "Your maintenance team shares updates and proof of repair.",
                "Review the fix and rate the service.",
              ].map((step, i) => (
                <p key={step}>
                  <b>0{i + 1}</b>
                  {step}
                </p>
              ))}
            </div>
          </div>
        </section>
      </main>
      <footer className="wrap top">
        <b>CampusFix</b>
        <span>
          Ask your property manager for a join code.
        </span>
      </footer>
    </div>
  );
}
