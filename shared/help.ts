/**
 * Help-centre questions and answers. Shared by the Help page and the "Ask Opportunity Radar AI" assistant,
 * so the assistant always answers from the same text people can read on the site.
 */
export const HELP_SECTIONS: Array<[string, Array<[string, string]>]> = [
  [
    'Getting started',
    [
      [
        'How do I create a profile?',
        'Sign up, then choose Career, Academic or Business in the onboarding screen. You can skip any type and add it later from Profiles.',
      ],
      [
        'Can I have more than one profile?',
        'Yes, one of each type per account. Your plan decides which ones are matched: Jobs covers a career profile, Jobs & Scholarships adds an academic profile, and Complete adds a business profile for tenders and contracts. The free trial includes all three.',
      ],
      [
        'Why do you ask for my nationality?',
        'Only to check published eligibility rules — many scholarships and some jobs are restricted by nationality or residency. Leave it blank and we will mark those opportunities as needing confirmation.',
      ],
    ],
  ],
  [
    'CV Builder',
    [
      [
        'How does CV import work?',
        'Your PDF or Word file is read in your browser and split into sections. You review every field before anything is saved. If a section was not recognised, you can add it manually.',
      ],
      [
        'How do I download my CV?',
        'Open the CV, then use “Download PDF”. This opens your browser’s print dialog — choose “Save as PDF”. If you cancel the dialog, or print the same unchanged CV again within a day, it still counts as one export. Word export is included in every plan and in the free trial.',
      ],
      [
        'Can I get an ordinary CV with no colour?',
        'Yes. Choose the Plain template: black text on white, one column, ruled headings and page numbers. Your content stays the same, so you can switch at any time.',
      ],
      [
        'Can I write a cover letter for a job that is not listed here?',
        'Yes, on every plan and in the free trial. Open CVs, choose the Cover letters tab, then “Write a letter”. Type the role and organisation and paste the notice if you have it. The letter uses only the facts in your CV, and you can edit it and download it as PDF or Word.',
      ],
      [
        'Can I restore an older version?',
        'Yes. Versions are saved automatically (at most every 10 minutes) and whenever you choose “Save version”. Open History in the editor to restore one.',
      ],
    ],
  ],
  [
    'Opportunities and matching',
    [
      [
        'What does “You qualify” mean?',
        'Our team has checked the notice’s requirements and, based on your profile, you meet them all. Most notices are read automatically, so you will more often see “You may qualify”: nothing we found rules you out, but check the official notice before you apply.',
      ],
      [
        'Can you check an opportunity I found elsewhere?',
        'Yes. Open “Check a notice”, paste the text or choose the PDF, and we show whether you can apply, what is unclear, the closing time and how well it fits. It is private: we do not save the notice.',
      ],
      [
        'Can I get pop-up alerts on my phone or computer?',
        'Yes. Open Settings, find Alerts, and switch on “Pop-ups on this device”. Your browser asks for permission once; after that, new matches and deadlines pop up even when Opportunity Radar is closed. Do this on each device you use. On an iPhone or iPad, first choose Share, then “Add to Home Screen”, and open Opportunity Radar from there.',
      ],
      [
        'Why is a score blank?',
        'If your profile does not contain enough information to score an opportunity fairly, we leave it blank instead of guessing. Add skills, fields or service lines to improve it.',
      ],
      [
        'What is a “Job board” listing?',
        'It was found on a job board that collects listings from elsewhere, and we have not confirmed the original posting. Prefer applying through the employer’s own site.',
      ],
      [
        'How often are opportunities refreshed?',
        'Automated sources are checked every six hours by default. Each listing shows when it was last checked.',
      ],
    ],
  ],
  [
    'Payments',
    [
      [
        'How does the free trial work?',
        'Every new account starts with a 7-day free trial, with everything included: jobs, scholarships and tenders. The 7 days start to count once online payments are open; until then everything stays free. We tell you two days before your trial ends. If you do not choose a plan, nothing is deleted: you can still see, download and delete everything you made, but matching, alerts and editing stop.',
      ],
      [
        'How do I pay?',
        'Choose a plan on the Billing page. Payments are processed by our payment provider; your plan activates only after the provider confirms the payment to our server.',
      ],
      [
        'Which currency are prices in?',
        'US dollars, in every country. Your bank converts the amount at its own rate when you pay.',
      ],
      [
        'Can I see amounts in another currency?',
        'Yes. Once you choose your country in your profile, dollar amounts also show about how much that is in your currency, at a daily exchange rate. To pick another currency, use “Currency” in Settings or at the bottom of any public page. You still pay in US dollars.',
      ],
      [
        'Does my plan renew automatically?',
        'No. Each payment covers one month. You can pay again at any time; time is added to your current period.',
      ],
      [
        'Can I change my plan before the month ends?',
        'Yes, to a bigger one. It starts at once, and the days left on your current plan are kept and used when the bigger one ends. A smaller plan can be chosen after the bigger one has ended, because the bigger one already includes everything in it.',
      ],
    ],
  ],
];
