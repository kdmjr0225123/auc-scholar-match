import { Link } from 'react-router-dom';
import LegalLayout from '@/components/LegalLayout';

export default function Terms() {
  return (
    <LegalLayout title="Terms of Service" effectiveDate="December 24, 2026">
      <p>
        These terms cover your use of elevaid.app, run by Elevaid (“Elevaid,” “we,” “us”). By
        creating an account or using the site, you agree to them. Our{' '}
        <Link to="/privacy">Privacy Policy</Link> explains how we handle your data.
      </p>

      <h2>What Elevaid is</h2>
      <p>
        Elevaid matches Atlanta University Center students with scholarships based on the profile
        they give us, and offers tools like an application tracker, deadline reminders and a resume
        reviewer. <strong>The core service is free for students, and we intend to keep it free.</strong>
      </p>
      <p>
        <strong>Elevaid Pro</strong> adds application-strengthening tools: resume checks against a
        specific scholarship’s criteria and essay critique. Pro may be provided free during a pilot,
        sponsored by your school, or offered for a fee in the future. If Pro is ever offered for a
        fee, the price and terms will be shown before you pay, and pilot or sponsored access will
        not convert to a paid plan without your agreement. We may change, limit or end pilot access
        at the end of a pilot term with notice in the app or by email.
      </p>

      <h2>Your work stays yours</h2>
      <p>
        Pro essay critique coaches; it is designed not to write your essay. It scores your draft,
        asks questions, and points to sentences to reconsider, and it is designed not to generate
        replacement sentences for you beyond a short example phrase. Your draft history shows your
        own words over time. You agree not to use Elevaid to misrepresent your work, and you remain
        responsible for everything you submit to a sponsor. Scholarship sponsors and schools may
        have their own rules about AI assistance — follow them.
      </p>

      <h2>No guarantee of awards</h2>
      <p>
        A match means your profile appears to meet a scholarship’s published requirements. It isn’t
        an application, and it doesn’t guarantee you’ll be eligible, selected or paid. Sponsors make
        every award decision. Resume feedback, resume-strengthening checks and essay critiques are
        generated with AI and are suggestions, not professional advice and not a prediction of any
        sponsor’s decision. Scores are guidance for revision, not grades.
      </p>

      <h2>Scholarship information</h2>
      <p>
        Scholarships are offered by third-party sponsors, not by Elevaid. We work to keep listings
        accurate, but amounts, deadlines and requirements can change or contain errors.{' '}
        <strong>Always confirm details on the sponsor’s own site before you apply.</strong> We
        aren’t responsible for third-party sites or their programs.
      </p>

      <h2>Founding Circle</h2>
      <p>
        Founding Circle membership is by invitation. Each invite can be claimed once, by the student
        it was issued to, and founding member numbers are assigned in claim order and are not
        transferable or reissued. Invites and founding status have no cash value and may be revoked
        if obtained by misrepresentation. Founding status does not guarantee Pro access beyond any
        pilot term stated when you claim your invite.
      </p>

      <h2>Your account</h2>
      <ul>
        <li>You must be at least 13. Elevaid is built for current college students.</li>
        <li>Give accurate profile information; your matches depend on it.</li>
        <li>Keep your password private. You’re responsible for activity on your account.</li>
      </ul>

      <h2>Acceptable use</h2>
      <p>Don’t:</p>
      <ul>
        <li>use someone else’s account or impersonate anyone;</li>
        <li>upload content you don’t have the right to share, or anything unlawful or harmful;</li>
        <li>submit another student’s work as your own, or use critique tools to disguise work that
          isn’t yours;</li>
        <li>scrape, copy or resell scholarship listings or other site content in bulk, or attempt to
          extract other students’ data;</li>
        <li>try to break, overload or get around the security of the service.</li>
      </ul>

      <h2>Your content</h2>
      <p>
        You own what you create and upload — your resume, essay drafts and stories. You let us store
        and process them only to run the service for you, as described in the Privacy Policy. We do
        not use your content to train AI models, and we do not publish it.
      </p>

      <h2>Ending your account</h2>
      <p>
        You can stop using Elevaid at any time and ask us to delete your account by emailing{' '}
        <a href="mailto:support@elevaid.app">support@elevaid.app</a> (see the Privacy Policy for
        what deletion covers and how long it takes). We may suspend or close accounts that break
        these terms or put other users or the service at risk.
      </p>

      <h2>Disclaimers and limitation of liability</h2>
      <p>
        Elevaid is provided “as is” and “as available,” without warranties of any kind. To the
        fullest extent the law allows, Elevaid won’t be liable for indirect, incidental or
        consequential damages, or for lost awards or opportunities, arising from your use of the
        service. Our total liability for any claim is limited to $100.
      </p>

      <h2>Governing law</h2>
      <p>
        These terms are governed by the laws of the State of Georgia, without regard to its
        conflict-of-law rules. Any dispute will be handled in the state or federal courts located in
        Georgia.
      </p>

      <h2>Changes to these terms</h2>
      <p>
        We may update these terms. We’ll change the date above, and for significant changes we’ll let
        you know by email or in the app. Continuing to use Elevaid after changes take effect means
        you accept them.
      </p>

      <h2>Contact</h2>
      <p>
        Elevaid · <a href="mailto:support@elevaid.app">support@elevaid.app</a>
      </p>
    </LegalLayout>
  );
}
