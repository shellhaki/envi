import Brand from "@/components/brand";
import ThemeToggle from "@/components/theme-toggle";
import SetPasswordForm from "./set-password-form";

// The link from the set-password email. Its token and default password are after the #, which browsers
// never send to a server; the form reads them in the browser.
export default function SetPasswordPage() {
  return <main className="auth-page"><header><Brand /><ThemeToggle /></header><section className="auth-box">
    <span className="kicker">Your password</span>
    <h1>Set your password</h1>
    <SetPasswordForm />
  </section></main>;
}
