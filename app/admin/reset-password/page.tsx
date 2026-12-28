import { updatePassword } from "@/lib/actions/auth";
import { AuthCard, NewPasswordFields } from "@/components/auth/AuthCard";

export default function ResetPasswordPage() {
  return (
    <AuthCard title="Set a new password" action={updatePassword} submit="Save password" busy="Saving…">
      <NewPasswordFields />
    </AuthCard>
  );
}
