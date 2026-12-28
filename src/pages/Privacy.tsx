import { Link } from 'react-router-dom';
import LegalLayout from '@/components/LegalLayout';

export default function Privacy() {
  return (
    <LegalLayout title="Privacy Policy" effectiveDate="December 28, 2026">
      <p>
        Elevaid (“Elevaid,” “we,” “us”) runs elevaid.app, which matches students at Atlanta
        University Center schools with scholarships they qualify for. This policy explains what we
        collect, why, who helps us run the service, and the choices you have. Questions go
        to <a href="mailto:support@elevaid.app">support@elevaid.app</a>.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Account.</strong> Your email address and password. Sign-in is handled by Supabase
          Auth, which stores your password in hashed form. We never see it.
        </li>
        <li>
          <strong>Profile.</strong> First and last name, school, major, GPA and graduation year, plus
          a copy of your email so we can send you matches. We use these to check you against each
          scholarship’s eligibility rules.
        </li>
        <li>
          <strong>Resume (optional).</strong> If you upload one, the file (PDF, DOC or DOCX, up to
          8&nbsp;MB) is kept in private storage tied to your account. You can replace or remove it
          on your Profile page at any time.
        </li>
        <li>
          <strong>Resume reviews (optional).</strong> If you use the resume reviewer, we save the text
          we read from your resume along with the scores and suggested edits, so you can come back
          to them. You can delete a saved review, including that text, from the Resume Review
          page at any time.
        </li>
        <li>
          <strong>Elevaid Pro (if you have access).</strong> Essay drafts you save, the critiques we
          generate for them, stories you save in your story bank, which stories you link to which
          essay, resume-strengthening checks (the resume text you paste or upload for a check, the
          scholarship it was checked against, and the results), and your Pro access record (how you
          got Pro — pilot, school sponsorship, or paid — and when it started or ends). Drafts are
          kept as a version history so you can compare revisions; earlier drafts cannot be edited,
          only superseded by a new draft.
        </li>
        <li>
          <strong>Application tracker and outcomes.</strong> Which scholarships you’ve marked as
          saved, applied or completed, and — only if you tell us — how an application turned out:
          won (and the amount), not selected, waitlisted, or no response.
        </li>
        <li>
          <strong>Founding Circle invites.</strong> If you join through an invite, we store the invite
          record (member number, the organization or group it was issued through, and that your
          account claimed it). Your founding member number is shown on your own dashboard.
        </li>
        <li>
          <strong>Public match preview.</strong> The preview on our homepage does not need an account
          and does not store what you enter. School, major and GPA band are used to compute the
          estimate and then discarded, apart from an anonymous count of previews by school.
        </li>
        <li>
          <strong>Email settings.</strong> Whether you’ve unsubscribed, and when we last sent you a
          match email.
        </li>
        <li>
          <strong>Usage and error data.</strong> We record page views and a few product events (such
          as signing up, viewing matches, clicking Apply, marking an application, claiming an
          invite, or running a Pro check) with PostHog, and app crashes with Sentry. Events include
          things like your school and scholarship amounts — never your name, email, GPA, resume or
          essay text. For most students these events are not linked to their identity. The one
          exception is the Founding Circle pilot cohort: so we can measure whether the pilot works,
          founding members’ events are linked to their account ID, school and Pro status. That is
          stated in the founding invite before you claim a seat. We don’t record your screen or
          keystrokes.
        </li>
      </ul>

      <h2>How we use it</h2>
      <ul>
        <li>To match you with scholarships and show why you qualify.</li>
        <li>
          To send you account emails, such as password resets. We don’t send match emails or
          deadline reminders yet. If we start, they’ll be about scholarships that fit your profile.
        </li>
        <li>To give you resume and essay feedback when you ask for it.</li>
        <li>To keep the service working, fix bugs and decide what to build next.</li>
      </ul>

      <h2>AI features and Groq</h2>
      <p>
        AI features only run when you start them: the resume reviewer, Pro resume strengthening,
        and Pro essay critique. When you run one, our server sends the relevant text — your resume
        text, or your essay draft and its prompt — plus limited profile context (school, major,
        graduation year, GPA) to Groq, our AI provider, which returns the feedback. Files
        themselves are not sent; only extracted text.
      </p>
      <p>
        Groq is not permitted to use your inputs or its outputs to train or fine-tune models.
        Inference data is not retained by default; Groq may keep limited reliability and
        abuse-prevention logs for up to 30 days.
      </p>
      <p>
        We never use your resume, essays or stories to train AI models, and we do not share them
        with any other AI provider. Your Pro data stays in Elevaid’s own database; it is not shared
        with any other product unless you explicitly connect accounts.
      </p>

      <h2>Access inside Elevaid</h2>
      <p>
        Elevaid is run by a small team. The account administrator can access student records —
        including profiles, resumes, essay drafts and stories — when needed to operate the service,
        fix problems, prevent abuse, or respond to a support request. Access is limited to the
        administrator account, protected by sign-in plus a separate console PIN, and is not used for
        advertising or shared outside Elevaid. Other students cannot see your records.
      </p>

      <h2>Who we share it with</h2>
      <p>
        <strong>
          We never sell your data, we don’t run ads, and we don’t share your profile with colleges,
          lenders or marketers.
        </strong>{' '}
        We share data only with the services that run Elevaid for us, and only for that purpose:
      </p>
      <ul>
        <li>Supabase: database, sign-in, file storage and server functions</li>
        <li>Vercel: website hosting</li>
        <li>Resend: email delivery</li>
        <li>Groq: AI feedback, only when you run an AI feature (see above)</li>
        <li>PostHog: product analytics (see Usage and error data)</li>
        <li>Sentry: crash and error reporting</li>
        <li>
          Google Fonts: the Sora and DM Sans typefaces load from Google’s servers, so your browser
          sends Google your IP address and basic request details when a page loads. We don’t send
          Google your account or profile data.
        </li>
      </ul>
      <p>
        <strong>Schools.</strong> Our goal is for schools to fund Elevaid Pro; your data never does. If your
        school sponsors or endorses Elevaid, the school sees anonymous totals only: how many
        students are active, matches found, applications marked, and dollars applied for and
        reported won, broken down by school and by free vs Pro. Totals never include your name,
        email, GPA, resume or essays. A school can see your individual record only if you explicitly
        opt in, and you can revoke that opt-in at any time. We do not share identifying information
        with any school without that consent. If a sponsored pilot involves education records, we
        will confirm the applicable requirements (including FERPA) with the school before any
        individual-level sharing begins.
      </p>
      <p>
        We may also disclose information if the law requires it, or to protect the safety of our
        users or the service.
      </p>

      <h2>Cookies and local storage</h2>
      <p>
        We don’t use advertising or cross-site tracking cookies. Your browser stores your sign-in
        session locally so you stay signed in. Product analytics (PostHog) is configured to be
        cookieless — it keeps its identifiers in memory only and sets no cookies or local-storage
        entries — and error reporting (Sentry) sends no cookies. If that ever changes, we’ll
        update this section first.
      </p>

      <h2>Emails and unsubscribing</h2>
      <p>
        We don’t send match emails or deadline reminders yet. If we start, every one will have a
        one-click unsubscribe link. Account emails, like password resets, are sent only when needed
        and can’t be turned off.
      </p>

      <h2>How long we keep it</h2>
      <p>
        We keep your account data — including essay draft history, which exists so you can compare
        revisions — until you delete it or ask us to. Analytics and error reports are kept for a
        limited period under our providers’ standard retention settings.
      </p>

      <h2>Your choices and deleting your data</h2>
      <ul>
        <li>Update your profile, or replace or remove your resume, on your Profile page.</li>
        <li>Delete individual essays and stories in Pro.</li>
        <li>Delete a saved resume review, including its stored text, on the Resume Review page.</li>
        <li>Unsubscribe from match and reminder emails, if we start sending them, from any of those emails.</li>
        <li>
          Ask for a copy of your data, or for your whole account to be deleted, by emailing{' '}
          <a href="mailto:support@elevaid.app">support@elevaid.app</a> from the address on your
          account. Within 30 days we will delete your account, profile, uploaded resume,
          resume-review text and results, essay drafts and critiques, stories, application tracker
          and outcomes, and Pro access record.
        </li>
      </ul>
      <p>
        Two honest limits: copies in routine database backups are overwritten on our backup cycle
        rather than erased instantly, and anonymous aggregate numbers already shared with a school
        (which never identified you) cannot be pulled back. Founding Circle member numbers are not
        reissued; deleting your account retires your number.
      </p>

      <h2>Security</h2>
      <p>
        Data is encrypted in transit. Database access rules limit each student to their own records
        (administrator access is described above), and resumes sit in private storage that is opened
        only through short-lived links. No system is perfectly secure, so please use a password you
        don’t use anywhere else.
      </p>

      <h2>Age</h2>
      <p>
        Elevaid is built for college students. You must be at least 13 to use it. If we learn that
        someone under 13 has created an account, we’ll delete it.
      </p>

      <h2>Changes to this policy</h2>
      <p>
        If we change this policy we’ll update the date above, and for significant changes we’ll let
        you know by email or in the app. See also our <Link to="/terms">Terms of Service</Link>.
      </p>

      <h2>Contact</h2>
      <p>
        Elevaid · <a href="mailto:support@elevaid.app">support@elevaid.app</a>
      </p>
    </LegalLayout>
  );
}
