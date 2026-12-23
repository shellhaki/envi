import Brand from "@/components/brand";
import StepForm from "./step-form";

// What Envi Secrets still asks after Envi Auth: a code from the authenticator app, or the recovery key when the
// password was reset.
export default async function ContinuePage({ searchParams }: { searchParams: Promise<{ step?: string | string[] }> }) {
  const step = (await searchParams).step === "recovery" ? "recovery" : "totp";
  return <main className="auth-split auth-split-solo">
    <section className="auth-card">
      <header><Brand /></header>
      <div className="auth-body"><StepForm key={step} step={step} /></div>
    </section>
  </main>;
}
