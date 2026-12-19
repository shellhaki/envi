import Brand from "@/components/brand";
import ThemeToggle from "@/components/theme-toggle";
import RecoverForm from "./recover-form";

// The reset flow: RecoverForm renders the heading for its current state (email step, reset step, new key, or finished).
export default function RecoverPage() {
  return <main className="auth-page"><header><Brand /><ThemeToggle /></header><section className="auth-box">
    <RecoverForm />
  </section></main>;
}