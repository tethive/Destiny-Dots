import "server-only";

/**
 * ATS scoring that needs no AI.
 *
 * Every point below comes from something an applicant tracking system actually
 * does: can it find your contact details, can it find your sections, can it
 * read your file as text at all. The score is the sum of named checks, and the
 * report lists each one, so a student can see exactly what to fix rather than
 * being handed a number.
 *
 * What is deliberately NOT here: how good the writing is, which roles suit
 * them, what the market wants. That is judgement, it needs a model, and when
 * the model is unavailable those sections are left out rather than invented.
 * The module this was ported from filled them with a fixed list — every
 * student got "Software Engineer, 55% fit" and the same three trends.
 */

export type AtsCheck = {
  id: string;
  label: string;
  /** Points earned. */
  score: number;
  max: number;
  passed: boolean;
  /** What to do about it, when it did not pass. */
  fix?: string;
};

export type AtsGroup = {
  id: string;
  label: string;
  score: number;
  max: number;
  checks: AtsCheck[];
};

export type AtsAnalysis = {
  /** 0-100, the sum of every check. */
  score: number;
  groups: AtsGroup[];
  /** Flattened failures, worst first, for a short "fix these" list. */
  topFixes: string[];
  /** Skills found in the text, by family. */
  skills: { languages: string[]; frameworks: string[]; tools: string[]; other: string[] };
  /** True when the file produced too little text to be a readable CV. */
  looksUnreadable: boolean;
};

/* -------------------------------------------------------------------------- */
/* Skill vocabulary                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Keyword families, covering the domains Destiny Dots teaches. Matching is
 * literal and case-insensitive on word boundaries, which is roughly what a
 * keyword-matching ATS does.
 */
const SKILLS = {
  languages: [
    "Python", "Java", "JavaScript", "TypeScript", "C++", "C#", "Go", "Rust", "Kotlin", "Swift",
    "PHP", "Ruby", "Scala", "R", "MATLAB", "Solidity", "Bash", "PowerShell", "SQL", "HTML", "CSS",
  ],
  frameworks: [
    "React", "Next.js", "Angular", "Vue", "Svelte", "Node.js", "Express", "NestJS", "Django",
    "Flask", "FastAPI", "Spring Boot", "Spring", ".NET", "Laravel", "Rails", "Flutter",
    "React Native", "Tailwind", "Bootstrap", "PyTorch", "TensorFlow", "Keras", "scikit-learn",
    "LangChain", "Hugging Face", "Unity", "Unreal",
  ],
  tools: [
    "PostgreSQL", "MySQL", "MongoDB", "Redis", "SQLite", "Elasticsearch", "Cassandra", "DynamoDB",
    "Docker", "Kubernetes", "Terraform", "Ansible", "Jenkins", "GitHub Actions", "GitLab CI",
    "AWS", "Azure", "GCP", "Firebase", "Vercel", "Linux", "Git", "Kafka", "RabbitMQ", "Spark",
    "Airflow", "dbt", "Hadoop", "Databricks", "Snowflake", "Tableau", "Power BI", "Excel",
    "Figma", "Postman", "Wireshark", "Nmap", "Burp Suite", "Metasploit", "Splunk", "Wazuh",
    "Ethereum", "Hardhat", "Truffle", "Web3.js", "ESP32", "Arduino", "Raspberry Pi", "MQTT",
  ],
  other: [
    "Machine Learning", "Deep Learning", "NLP", "Computer Vision", "Data Analysis",
    "Data Structures", "Algorithms", "System Design", "Microservices", "REST API", "GraphQL",
    "CI/CD", "DevOps", "Agile", "Scrum", "Penetration Testing", "Incident Response",
    "Threat Hunting", "Cryptography", "Smart Contracts", "Blockchain", "IoT", "Embedded Systems",
    "AR", "VR", "5G", "Cloud Computing", "Unit Testing", "TDD",
  ],
} as const;

function findSkills(text: string, vocabulary: readonly string[]): string[] {
  const found: string[] = [];
  for (const skill of vocabulary) {
    // Escape regex metacharacters (C++, .NET, Node.js) and require a boundary.
    const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(text)) found.push(skill);
  }
  return found;
}

/* -------------------------------------------------------------------------- */
/* Signals                                                                      */
/* -------------------------------------------------------------------------- */

export const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
/**
 * Indian mobile numbers, with or without +91 and with the 5-5 space people
 * actually type ("+91 98765 43210"), plus generic 10-digit forms.
 */
export const PHONE = /(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b|\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/;
/** Indian cities we teach into, for the location check. */
export const CITY = /\b(Bengaluru|Bangalore|Chennai|Hyderabad|Mumbai|Pune|Delhi|Noida|Gurugram|Gurgaon|Kolkata|Coimbatore|Kochi|Ahmedabad|Jaipur)\b/i;
const GITHUB = /github\.com\/[a-z0-9_-]+/i;
const LINKEDIN = /linkedin\.com\/in\/[a-z0-9_-]+/i;
const PORTFOLIO = /https?:\/\/(?!(?:www\.)?(?:github|linkedin)\.com)[a-z0-9-]+\.[a-z]{2,}/i;
/** A measurable outcome: a percentage, a multiple, a money figure, or a count. */
const METRIC = /\b\d{1,3}(?:\.\d+)?\s?%|\b\d+(?:\.\d+)?\s?x\b|[₹$]\s?\d|\b\d{3,}\+?\s+(?:users|requests|records|rows|events|students|downloads)/i;

const SECTION_WORDS = {
  education: /\b(education|academic|qualification|b\.?tech|b\.?e\b|m\.?tech|bachelor|degree|university|college)\b/i,
  skills: /\b(skills?|technical skills|technologies|tech stack|competenc)/i,
  experience: /\b(experience|employment|internship|work history|professional)\b/i,
  projects: /\b(projects?|portfolio)\b/i,
  summary: /\b(summary|objective|profile|about me)\b/i,
};

/** Verbs that open a strong CV bullet. */
const ACTION_VERBS = [
  "built", "designed", "developed", "implemented", "led", "shipped", "automated", "reduced",
  "improved", "optimised", "optimized", "migrated", "deployed", "created", "architected",
  "integrated", "analysed", "analyzed", "delivered", "launched", "scaled", "refactored",
];

function countActionBullets(text: string): { withVerb: number; total: number } {
  const bullets = text
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/^[-•*●▪·o]\s*/, ""))
    .filter((l) => l.length > 25);
  const withVerb = bullets.filter((l) => ACTION_VERBS.some((v) => new RegExp(`^${v}`, "i").test(l))).length;
  return { withVerb, total: bullets.length };
}

/* -------------------------------------------------------------------------- */
/* Scoring                                                                      */
/* -------------------------------------------------------------------------- */

function check(id: string, label: string, earned: number, max: number, fix?: string): AtsCheck {
  const score = Math.max(0, Math.min(max, earned));
  return { id, label, score, max, passed: score >= max, ...(score < max && fix ? { fix } : {}) };
}

/**
 * Scores a CV out of 100 on things an ATS can measure. `parsed` is optional —
 * pass the structured extraction when there is one, and the section checks get
 * more accurate.
 */
export function analyseAts(
  rawText: string,
  parsed?: { technicalSkills?: string[]; projects?: unknown[]; workExperience?: unknown[]; education?: unknown[] },
): AtsAnalysis {
  const text = rawText ?? "";
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  // Under this, the file is almost certainly a scan or an image-only export,
  // which an ATS reads as an empty document.
  const looksUnreadable = words < 80;

  const skills = {
    languages: findSkills(text, SKILLS.languages),
    frameworks: findSkills(text, SKILLS.frameworks),
    tools: findSkills(text, SKILLS.tools),
    other: findSkills(text, SKILLS.other),
  };
  const skillCount = new Set([...skills.languages, ...skills.frameworks, ...skills.tools, ...skills.other]).size;

  const bullets = countActionBullets(text);
  const projectCount = Math.max(parsed?.projects?.length ?? 0, SECTION_WORDS.projects.test(text) ? 1 : 0);

  const groups: AtsGroup[] = [
    {
      id: "readable",
      label: "Machine readable",
      score: 0,
      max: 18,
      checks: [
        check(
          "text-layer",
          "The file contains selectable text",
          looksUnreadable ? 0 : 12,
          12,
          "An ATS reads text, not pictures. Export from Word or Google Docs as PDF — never scan a printout or save a design as an image.",
        ),
        check(
          "length",
          "Long enough to describe your work",
          words >= 200 ? 6 : words >= 120 ? 3 : 0,
          6,
          "A one-page CV should still run to roughly 250–400 words. Expand your project and internship bullets.",
        ),
      ],
    },
    {
      id: "contact",
      label: "Contact details",
      score: 0,
      max: 18,
      checks: [
        check("email", "Email address", EMAIL.test(text) ? 8 : 0, 8, "Put a plain email address in the header, as text rather than an icon."),
        check("phone", "Phone number", PHONE.test(text) ? 7 : 0, 7, "Add a phone number in the header, digits only, with the country code."),
        check(
          "location",
          "City",
          CITY.test(text) || /\bindia\b/i.test(text) ? 3 : 0,
          3,
          "Name your city. Recruiters filter by location before they read anything else.",
        ),
      ],
    },
    {
      id: "links",
      label: "Proof of work",
      score: 0,
      max: 14,
      checks: [
        check("github", "GitHub profile", GITHUB.test(text) ? 7 : 0, 7, "Add your GitHub URL in full (github.com/yourname), written out so it survives copy-paste."),
        check("linkedin", "LinkedIn profile", LINKEDIN.test(text) ? 4 : 0, 4, "Add your LinkedIn URL. Recruiters look for it and its absence is noticed."),
        check("portfolio", "Live project or portfolio link", PORTFOLIO.test(text) ? 3 : 0, 3, "Link one deployed project. A working demo is worth more than another bullet point."),
      ],
    },
    {
      id: "sections",
      label: "Expected sections",
      score: 0,
      max: 20,
      checks: [
        check("education", "Education", SECTION_WORDS.education.test(text) ? 5 : 0, 5, "Add an Education section with your degree, college and year."),
        check("skills", "Skills", SECTION_WORDS.skills.test(text) ? 5 : 0, 5, "Add a Skills section. Group it as Languages / Frameworks / Tools so keyword matching finds each one."),
        check(
          "experience-or-projects",
          "Experience or projects",
          SECTION_WORDS.experience.test(text) || projectCount > 0 ? 7 : 0,
          7,
          "Add a Projects or Internship section. Without one there is nothing for a recruiter to assess.",
        ),
        check("summary", "Summary or objective", SECTION_WORDS.summary.test(text) ? 3 : 0, 3, "Open with two lines saying what you do and what you are looking for."),
      ],
    },
    {
      id: "keywords",
      label: "Skill keywords",
      score: 0,
      max: 14,
      checks: [
        check(
          "skill-count",
          "Enough named technologies",
          skillCount >= 10 ? 10 : skillCount >= 6 ? 7 : skillCount >= 3 ? 4 : 0,
          10,
          "Name the specific technologies you have used. 'Backend development' matches nothing; 'Node.js, PostgreSQL, Docker' matches three filters.",
        ),
        check(
          "skill-spread",
          "A language, a framework and a tool",
          [skills.languages, skills.frameworks, skills.tools].filter((s) => s.length > 0).length >= 3 ? 4 : 0,
          4,
          "Cover all three: at least one language, one framework and one tool or platform.",
        ),
      ],
    },
    {
      id: "impact",
      label: "Evidence of impact",
      score: 0,
      max: 16,
      checks: [
        check(
          "metrics",
          "At least one measurable result",
          METRIC.test(text) ? 10 : 0,
          10,
          "Put a number on one thing: 'cut page load from 4s to 1.2s', 'handled 2,000 daily users', 'reduced cost by 30%'.",
        ),
        check(
          "action-verbs",
          "Bullets that start with what you did",
          bullets.total === 0 ? 0 : bullets.withVerb / bullets.total >= 0.5 ? 6 : bullets.withVerb > 0 ? 3 : 0,
          6,
          "Start each bullet with a verb — built, designed, reduced — not with 'Responsible for' or the project name.",
        ),
      ],
    },
  ];

  for (const group of groups) group.score = group.checks.reduce((sum, c) => sum + c.score, 0);
  const score = groups.reduce((sum, g) => sum + g.score, 0);

  const topFixes = groups
    .flatMap((g) => g.checks)
    .filter((c) => !c.passed && c.fix)
    .sort((a, b) => b.max - b.score - (a.max - a.score))
    .slice(0, 6)
    .map((c) => c.fix!);

  return { score, groups, topFixes, skills, looksUnreadable };
}

/**
 * How well a CV matches one job description, by keyword overlap. No AI: this is
 * the mechanical part a keyword-matching ATS does, and it is useful on its own.
 */
export function compareToJobDescription(resumeText: string, jobDescription: string) {
  const vocabulary = [...SKILLS.languages, ...SKILLS.frameworks, ...SKILLS.tools, ...SKILLS.other];
  const wanted = findSkills(jobDescription, vocabulary);
  const have = new Set(findSkills(resumeText, vocabulary).map((s) => s.toLowerCase()));

  const matched = wanted.filter((s) => have.has(s.toLowerCase()));
  const missing = wanted.filter((s) => !have.has(s.toLowerCase()));

  // Words the description repeats that are not in our vocabulary — often the
  // domain terms a CV should echo back.
  const emphasis = [...(jobDescription.toLowerCase().match(/[a-z][a-z+#.-]{3,}/g) ?? [])].reduce<Map<string, number>>(
    (counts, word) => counts.set(word, (counts.get(word) ?? 0) + 1),
    new Map(),
  );
  const resumeLower = resumeText.toLowerCase();
  const missingPhrases = [...emphasis.entries()]
    .filter(([word, n]) => n >= 3 && word.length > 4 && !STOP_WORDS.has(word) && !resumeLower.includes(word))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([word]) => word);

  return {
    matchPercent: wanted.length > 0 ? Math.round((matched.length / wanted.length) * 100) : 0,
    matched,
    missing,
    missingPhrases,
    skillsWanted: wanted.length,
  };
}

const STOP_WORDS = new Set([
  "with", "that", "this", "from", "have", "will", "your", "their", "about", "which", "work",
  "working", "team", "teams", "role", "roles", "candidate", "candidates", "experience", "years",
  "year", "should", "would", "must", "including", "strong", "good", "ability", "across", "within",
  "other", "will", "also", "such", "they", "them", "there", "where", "when", "while", "were",
  "company", "business", "please", "apply", "position", "opportunity", "responsibilities",
  "requirements", "qualifications", "preferred", "plus", "etc",
]);
