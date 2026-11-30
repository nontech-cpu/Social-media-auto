export default function PrivacyPolicyPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-16 text-slate-700">
      <div className="glass-panel rounded-3xl p-8">
        <h1 className="text-3xl font-bold text-slate-900">Privacy Policy</h1>
        <p className="mt-2 text-xs text-slate-500">Effective Date: November 26, 2026</p>
        <div className="mt-8 space-y-5 text-sm leading-relaxed text-slate-700">
          <p>
            SocialMediaAI connects to your Instagram Business or Creator account exclusively via Meta&apos;s official Graph API with your explicit OAuth consent, isolated strictly under your authenticated workspace login.
          </p>
          <h2 className="text-lg font-semibold text-slate-900">1. Data We Access</h2>
          <p>
            We access your Instagram profile metadata, published media insights (reach, likes, comments, shares, saves), audience activity distributions, and media publishing permissions solely to provide analytics, best-time recommendations, and user-approved scheduling.
          </p>
          <h2 className="text-lg font-semibold text-slate-900">2. Token Security &amp; Retention</h2>
          <p>
            OAuth access tokens are encrypted at rest using Fernet symmetric encryption, scoped per user account, and are never shared with third parties or used to post without your explicit confirmation.
          </p>
          <h2 className="text-lg font-semibold text-slate-900">3. Data Deletion</h2>
          <p>
            You may disconnect your Instagram account at any time inside Setup &amp; Brand or request complete data removal via our Data Deletion page.
          </p>
        </div>
      </div>
    </main>
  );
}
