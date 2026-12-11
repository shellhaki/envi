import Brand from "@/components/brand";
import ThemeToggle from "@/components/theme-toggle";
import SetPasswordForm from "./set-password-form";

// The link from the set-password email: it shows a temporary password once.
export default function SetPasswordPage() {
  return <main className="auth-page"><header><Brand /><ThemeToggle /></header><section className="auth-box">
    <span className="kicker">Your password</span>
    <h1>Your temporary password</h1>
    <SetPasswordForm />
  </section></main>;
}
