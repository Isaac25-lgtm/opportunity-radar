const UPDATED = '24 December 2026';

const PRIVACY: Array<[string, string[]]> = [
  [
    'Who we are',
    [
      'Opportunity Radar is an online service that helps people and businesses find and apply for opportunities. This notice explains what personal data we process and why. It is written with internationally recognised data-protection principles in mind, such as those of the EU General Data Protection Regulation (GDPR) and national laws including Uganda’s Data Protection and Privacy Act, 2019. It has not yet been reviewed by a lawyer, and we will update it after legal review.',
    ],
  ],
  [
    'What we collect',
    [
      'Account data: your name, email address, password (stored only as a salted hash) and timezone.',
      'Profile data you choose to enter: work history, education, skills, preferences, academic records, and business details such as registration status, services and turnover band.',
      'The country in your profile is also used to show amounts in your currency. If you choose a currency yourself, we save that choice.',
      'Documents you upload (CVs, company profiles, transcripts, certificates). These are stored privately and are only downloadable by you.',
      'Usage records: saved and dismissed opportunities, tracked applications, notifications, plan and payment status. We do not store card or mobile-money details — those are handled by our payment provider.',
    ],
  ],
  [
    'Why we use it',
    [
      'To provide the service you asked for: building CVs, matching your profiles to opportunities, and sending the alerts you enable.',
      'To check published eligibility criteria. Nationality and residency are used only for this.',
      'To secure the service, prevent abuse and keep audit records of administrative actions.',
    ],
  ],
  [
    'Who we share it with',
    [
      'We do not sell your data and do not share your CV or documents with employers or any third party.',
      'Service providers process data on our behalf: Cloudflare (hosting, database and storage), our email provider (alerts, when enabled) and our payment provider (payments, when enabled).',
      'The “Ask Opportunity Radar AI” help assistant is powered by DeepSeek. When you use it, your questions, the earlier messages in that chat, the page you are on and (if you are signed in) the name of your plan are sent to DeepSeek to write the answer. The assistant never sends your name, email, profile, CVs or documents. Chats are kept only in your browser tab, until you sign out or close it, and are not saved on our servers. Please do not type personal or confidential details into the chat.',
      'On the free trial and on every plan, “Check a notice” sends the text of the notice you paste to DeepSeek so it can be read. Your profile, name and email are not sent: the comparison with your profile happens on our own servers. We do not save the notice or the result; the text stays in your browser tab until you sign out or close the tab. Files you choose are read on your device; only their text is sent.',
      'When you write a letter and switch on “Write it with AI”, the work history, education, skills and other facts in the CV you chose, and the notice, are sent to DeepSeek to write it. The name, contact details, links and referees in their own fields are left out, and email addresses, phone numbers, links, street addresses and your full name are removed where we recognise them in the text. We cannot recognise every personal detail, so check what you have written in your CV first. The switch is off unless you turn it on, and without it the letter is drafted on our own servers.',
      'If you turn on pop-ups for a device, the alert is sent through the push service of your browser’s maker (such as Google, Mozilla, Microsoft or Apple). It is encrypted, so they cannot read it. Turning pop-ups off, or signing out, removes that device.',
      'Other AI features, such as reading uploaded CVs, are not currently enabled. If they are introduced, we will update this notice, send the minimum data needed, and never send another user’s data.',
    ],
  ],
  [
    'Your rights and choices',
    [
      'Download a copy of your data from Settings → Export my data.',
      'Correct your data at any time by editing your profiles and CVs.',
      'Delete individual documents, profiles or CVs, or permanently delete your account from Settings. Payment and subscription records and a log of important account actions are kept for accounting and security, under a random number instead of your name and email address.',
      'Turn email alerts and pop-ups off or change their frequency in Settings.',
    ],
  ],
  [
    'Retention',
    [
      'We keep your data while your account is active. When you delete your account we remove your profiles, CVs, documents, applications and notifications immediately. Server logs that contain no document contents are kept for a limited period for security.',
    ],
  ],
  ['Contact', ['Use the contact form and choose “Privacy / my data”.']],
];

const TERMS: Array<[string, string[]]> = [
  [
    'Using Opportunity Radar',
    [
      'You must provide accurate information and keep your password secure. You are responsible for what you submit to employers, funders and procuring entities.',
    ],
  ],
  [
    'No guarantees',
    [
      'We collect opportunities from official sources, recognised platforms and administrator-verified listings, but we cannot guarantee that a listing is accurate, complete or still open. Always confirm details on the official notice before applying.',
      'Match scores and eligibility labels are guidance based on the information available. They are not a decision by the employer, funder or procuring entity and do not guarantee selection.',
    ],
  ],
  [
    'Truthful content',
    [
      'The CV builder will not invent facts, and you must not use it to misrepresent your qualifications, experience, business records, certificates or past performance.',
    ],
  ],
  [
    'Plans and payments',
    [
      'New accounts start with a free trial of 7 days that includes every feature. The days are counted from the sign-up, or from the day online payments open if that is later. We ask for no payment details during the trial and charge nothing when it ends. Without a plan, the account stays open for reading, downloading and deleting your data.',
      'Paid plans last one month from confirmation of payment and do not renew automatically. Paying again for the same plan adds a month to it. A bigger plan starts at once, and the time left on your earlier plan is kept until the bigger one ends. A smaller plan can be bought when the bigger one has ended. Plan features are listed on the pricing page and may change with notice. Refunds are considered case by case through the contact form.',
    ],
  ],
  [
    'Acceptable use',
    [
      'Do not attempt to access other users’ data, scrape the service, upload malicious files, or use the service for unlawful purposes. We may suspend accounts that do.',
    ],
  ],
  ['Changes', ['We may update these terms and will show the date of the latest version on this page.']],
];

// Say only what is checked. No claim of certification: that needs an independent audit.
const ACCESSIBILITY: Array<[string, string[]]> = [
  [
    'Our aim',
    [
      'Everyone should be able to find and apply for opportunities, including people who are blind or have low vision, who are deaf or hard of hearing, who cannot use a mouse, or who find busy pages hard to follow. We work to meet the Web Content Accessibility Guidelines (WCAG) 2.2, level AA. This is the standard used to judge websites under the Americans with Disabilities Act (ADA) in the United States and similar laws elsewhere.',
    ],
  ],
  [
    'What we do',
    [
      'Everything works with a keyboard. Press Tab to move and Enter to choose. The first Tab on each page offers “Skip to content”.',
      'Pages have headings, labels and descriptions that screen readers can use, and new messages are read out.',
      'Text and controls stand out clearly from the background, and meaning is never shown by colour alone.',
      'Pages can be enlarged to 400% and work on small screens.',
      'Moving photos can be paused, and movement is switched off if your device asks for less motion.',
    ],
  ],
  [
    'How we check',
    [
      'We test the site with automated accessibility tools, with a keyboard only, at phone width and enlarged. It has not yet been audited by an independent specialist or tested by a panel of people with disabilities.',
    ],
  ],
  [
    'Known limits',
    [
      'Official notices open on other organisations’ websites, which we do not control.',
      'The live picture of your CV beside the editor is not read out by screen readers. The same content is in the form fields, and in the Word file or PDF you download.',
      'PDF files are made by your browser, so how well they are tagged for screen readers depends on the browser. The Word file is often the better choice for sharing with a screen-reader user.',
    ],
  ],
  [
    'Tell us about a problem',
    [
      'If something is hard to use, write to us through the contact form and choose “Accessibility”. Tell us the page and what you were trying to do. We will also give you the information another way if you need it.',
    ],
  ],
];

const PAGES = {
  privacy: { title: 'Privacy policy', sections: PRIVACY },
  terms: { title: 'Terms of use', sections: TERMS },
  accessibility: { title: 'Accessibility', sections: ACCESSIBILITY },
};

export default function Legal({ kind }: { kind: keyof typeof PAGES }) {
  const { title, sections } = PAGES[kind];
  return (
    <section className="py-14">
      <article className="container-page max-w-3xl">
        <h1 className="text-[34px] font-semibold sm:text-[42px]">{title}</h1>
        <p className="mt-2 text-sm text-ink-500">Last updated {UPDATED}</p>
        {sections.map(([h, ps]) => (
          <section key={h} className="mt-8">
            <h2 className="text-xl font-semibold">{h}</h2>
            {ps.length > 1 ? (
              <ul className="mt-3 list-disc space-y-2 pl-5 text-[15px] leading-relaxed text-ink-700">
                {ps.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-[15px] leading-relaxed text-ink-700">{ps[0]}</p>
            )}
          </section>
        ))}
      </article>
    </section>
  );
}
