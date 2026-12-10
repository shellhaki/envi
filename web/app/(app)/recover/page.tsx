import Brand from "@/components/brand";
import ThemeToggle from "@/components/theme-toggle";
import RecoverForm from "./recover-form";

export default function RecoverPage() {
  return <main className="auth-page"><header><Brand /><ThemeToggle /></header><section className="auth-box">
    <span className="kicker">Forgot your password</span>
    <h1>Reset your password</h1>
    <RecoverForm />
  </section></main>;
}
