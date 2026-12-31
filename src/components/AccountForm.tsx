import { useState } from 'react';

import { useStore } from '@/store';
import { useTheme } from '@/theme';
import { Button, Card, Field, Segmented, T } from './ui';

/** Log in, create an account, or ask for a password reset email. */
export function AccountForm() {
  const t = useTheme();
  const { register, logIn, sendReset } = useStore.getState();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const go = async () => {
    setBusy(true); setError(null); setNote(null);
    const problem = await (mode === 'login' ? logIn(email, password) : register(email, password));
    setBusy(false);
    if (problem) setError(problem);
  };
  const reset = async () => {
    if (!email.trim()) return setError('Type your email first, then tap this again.');
    setBusy(true); setError(null); setNote(null);
    const problem = await sendReset(email);
    setBusy(false);
    if (problem) setError(problem);
    else setNote(`If there is an account for ${email.trim()}, an email with a link to choose a new password is on its way. Check the spam folder too.`);
  };

  return (
    <Card style={{ gap: 10, marginTop: 14 }}>
      <Segmented value={mode} onChange={(m) => { setMode(m); setError(null); setNote(null); }} options={[{ value: 'login', label: 'Log in' }, { value: 'register', label: 'Create account' }]} />
      <T v="label" color={t.sub}>Email</T>
      <Field value={email} onChangeText={setEmail} placeholder="you@example.com" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" />
      <T v="label" color={t.sub}>Password</T>
      <Field value={password} onChangeText={setPassword} placeholder={mode === 'register' ? 'At least 6 characters' : 'Password'} secureTextEntry autoCapitalize="none" autoCorrect={false} />
      {error && <T v="strong" color={t.bad}>{error}</T>}
      {note && <T v="strong" color={t.good}>{note}</T>}
      <Button title={busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Create account'} kind="main" icon="check" disabled={busy || !email.trim() || !password} onPress={go} />
      {mode === 'login' && <Button small title="Forgot password? Send me a reset email" disabled={busy} onPress={reset} />}
    </Card>
  );
}
