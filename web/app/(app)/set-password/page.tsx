import Brand from "@/components/brand";
import SetPasswordForm from "./set-password-form";

// The link from the set-password email: it shows a temporary password once.
// SetPasswordForm renders the heading for its current state (opening, opened, or error).
export default function SetPasswordPage() {
  return <main className="auth-page"><header><Brand /></header><section className="auth-box">
    <SetPasswordForm />
  </section></main>;
}
