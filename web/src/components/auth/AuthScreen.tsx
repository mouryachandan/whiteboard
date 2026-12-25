import React, { useState } from 'react';
import { Sparkles, ArrowRight, Layers, Users, Zap } from 'lucide-react';
import { useAuth } from '../../state/AuthContext';
import { useToast } from '../../state/ToastContext';

interface AuthScreenProps {
  onSuccess?: (defaultBoardId?: string) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onSuccess }) => {
  const { login, register } = useAuth();
  const { notify } = useToast();
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
        notify('Welcome back to Mirro', 'success');
        onSuccess?.();
      } else {
        const defaultBoardId = await register(name, email, password);
        notify('Workspace created! Ready to collaborate.', 'success');
        onSuccess?.(defaultBoardId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="h-screen h-[100dvh] w-full flex bg-slate-50 select-text-allowed overflow-y-auto">
      {/* Left brand panel */}
      <div className="hidden lg:flex lg:w-[52%] relative overflow-hidden bg-slate-950 text-white p-12 flex-col justify-between">
        <div
          className="absolute inset-0 opacity-20"
          style={{
            backgroundImage: 'radial-gradient(rgba(148,163,184,0.8) 1px, transparent 1px)',
            backgroundSize: '28px 28px',
          }}
        />
        <div className="absolute -top-24 -right-24 w-96 h-96 bg-indigo-500/30 rounded-full blur-3xl" />
        <div className="absolute -bottom-20 -left-20 w-80 h-80 bg-violet-500/20 rounded-full blur-3xl" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg">
            <Layers className="w-5 h-5 text-white" />
          </div>
          <span className="text-xl font-bold tracking-tight">Mirro</span>
        </div>

        <div className="relative z-10 max-w-md space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/10 text-xs font-medium text-indigo-200">
            <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
            Real-time CRDT + AI Facilitation
          </div>
          <h1 className="text-4xl font-bold leading-tight tracking-tight">
            Where teams think visually, together in real time.
          </h1>
          <p className="text-slate-300 text-sm leading-relaxed">
            An infinite collaborative whiteboard engineered with Yjs conflict-free sync,
            offline editing, version history, role-based access, and an async AI facilitator.
          </p>

          <div className="grid grid-cols-1 gap-3 pt-2">
            {[
              { icon: Users, title: 'Multiplayer CRDT Canvas', desc: '10+ live editors, cursors, zero conflicts, offline merge' },
              { icon: Sparkles, title: 'AI Facilitator Worker', desc: 'Cluster sticky notes, text-to-diagram & instant summaries' },
              { icon: Zap, title: 'Built for Scale', desc: '2,000+ objects @ 60 FPS with snapshot compaction' },
            ].map((item) => (
              <div
                key={item.title}
                className="flex items-start gap-3 p-3.5 rounded-xl bg-white/[0.05] border border-white/10 backdrop-blur-sm"
              >
                <div className="p-2 rounded-lg bg-indigo-500/20 text-indigo-300">
                  <item.icon className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-sm font-semibold">{item.title}</div>
                  <div className="text-xs text-slate-400 mt-0.5">{item.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 text-xs text-slate-500">
          Mirro Collaborative Platform · Neon PostgreSQL · Yjs · AI
        </div>
      </div>

      {/* Right form panel */}
      <div className="flex-1 flex items-center justify-center p-5 sm:p-10 lg:p-12">
        <div className="w-full max-w-md space-y-5 sm:space-y-6 bg-white lg:bg-transparent p-5 sm:p-7 lg:p-0 rounded-2xl lg:rounded-none border border-slate-200/80 lg:border-0 shadow-sm lg:shadow-none">
          <div className="lg:hidden flex items-center gap-2.5 mb-2">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 flex items-center justify-center text-white">
              <Layers className="w-5 h-5" />
            </div>
            <span className="text-xl font-bold text-slate-900">Mirro</span>
          </div>

          <div>
            <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
              {mode === 'login' ? 'Sign in to Mirro' : 'Create your Mirro account'}
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              {mode === 'login'
                ? 'Jump back into your collaborative boards.'
                : 'Start with a free workspace and a pre-seeded brainstorm board.'}
            </p>
          </div>

          <div className="flex p-1 bg-slate-200/70 rounded-xl">
            <button
              type="button"
              onClick={() => { setMode('register'); setError(null); }}
              className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all ${
                mode === 'register' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Create Account
            </button>
            <button
              type="button"
              onClick={() => { setMode('login'); setError(null); }}
              className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all ${
                mode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Sign In
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Full name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Work email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="alex@company.com"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Password</label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition"
              />
            </div>

            {error && (
              <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-sm transition-colors"
            >
              {submitting
                ? 'Please wait…'
                : mode === 'login'
                  ? 'Sign In'
                  : 'Get Started Free'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
