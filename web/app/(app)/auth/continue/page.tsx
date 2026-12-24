import Brand from "@/components/brand";
import StepForm from "./step-form";

// What Envi Secrets still asks after Envi Auth when the password was reset: the recovery key.
export default function ContinuePage() {
  return <main className="auth-split auth-split-solo">
    <section className="auth-card">
      <header><Brand /></header>
      <div className="auth-body"><StepForm /></div>
    </section>
  </main>;
}
