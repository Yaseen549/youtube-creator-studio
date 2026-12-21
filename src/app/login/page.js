import { getServerEnv } from '@/lib/env';
import { getAuthBoundaryState } from '@/services/security/session';
import { LoginForm } from '@/components/auth/LoginForm';

export const dynamic = 'force-dynamic';

export default function LoginPage() {
  const boundary = getAuthBoundaryState(process.env);
  const env = getServerEnv();
  return <LoginForm authMode={boundary.mode} studioName={env.STUDIO_NAME} />;
}
