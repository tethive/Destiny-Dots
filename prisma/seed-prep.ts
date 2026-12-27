/**
 * Interview prep seed: the question banks, target companies and roles, and the
 * starter knowledge base the interview AI retrieves from.
 *
 *   npm run db:seed:prep
 *
 * Safe to re-run. Questions are replaced wholesale (they are generated, so
 * there is nothing to preserve); companies, roles and knowledge are upserted by
 * their natural key, so an admin's edits survive.
 *
 * Indexing the knowledge base for retrieval is a separate step, because it
 * costs embedding quota and may be pointed at a different model:
 *   npm run prep:reindex
 *
 * Originally written by Sanjay as part of the standalone interview preparation
 * platform. The four aptitude generators below are his, carried over intact so
 * the arithmetic and the answer rotation behave exactly as they did there.
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import type { AnswerOption, PrepDifficulty, TestSection } from "../src/generated/prisma/enums";

const url = process.env.DATABASE_URL ?? "";
if (!/localhost|127\.0\.0\.1/.test(url) && process.env.SEED_ALLOW_REMOTE !== "1") {
  console.error("Refusing to seed a non-local database. Set SEED_ALLOW_REMOTE=1 to override.");
  process.exit(1);
}

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

/* ══════════════════════════════════════════════════════════════════════════ */
/* Aptitude question generators                                                 */
/* ══════════════════════════════════════════════════════════════════════════ */

interface GeneratedQ {
  section: 'quantitative' | 'logical' | 'verbal' | 'data_interpretation';
  topic: string;
  difficulty: 'easy' | 'medium' | 'hard';
  text: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: 'A' | 'B' | 'C' | 'D';
  explanation: string;
  supportingData: Record<string, unknown>;
}

const COMPANIES = ['Google', 'Amazon', 'Microsoft', 'TCS / Infosys', 'Startup / Product'];
const ROLES = [
  'Software Engineer',
  'Full Stack Developer',
  'AI / ML Engineer',
  'Data Analyst',
  'Embedded / IoT Engineer',
];

function tagMeta(idx: number, difficulty: 'easy' | 'medium' | 'hard') {
  const level = difficulty === 'easy' ? 'Level 1' : difficulty === 'medium' ? 'Level 2' : 'Level 3';
  return {
    level,
    company: COMPANIES[idx % COMPANIES.length],
    role: ROLES[idx % ROLES.length],
  };
}

function rotateOptions(
  correctVal: string,
  wrong1: string,
  wrong2: string,
  wrong3: string,
  idx: number
): { optionA: string; optionB: string; optionC: string; optionD: string; correctOption: 'A' | 'B' | 'C' | 'D' } {
  const slots: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];
  const correctPos = idx % 4;
  const wrongs = [wrong1, wrong2, wrong3];
  const arr = new Array<string>(4);
  let wi = 0;
  for (let i = 0; i < 4; i++) {
    arr[i] = i === correctPos ? correctVal : wrongs[wi++];
  }
  return {
    optionA: arr[0],
    optionB: arr[1],
    optionC: arr[2],
    optionD: arr[3],
    correctOption: slots[correctPos],
  };
}

function generateQuantitative(count: number): GeneratedQ[] {
  const out: GeneratedQ[] = [];
  for (let i = 0; i < count; i++) {
    const difficulty: 'easy' | 'medium' | 'hard' = i < 84 ? 'easy' : i < 167 ? 'medium' : 'hard';
    const meta = tagMeta(i, difficulty);

    if (difficulty === 'easy') {
      const variant = i % 3;
      if (variant === 0) {
        const base = 200 + (i % 20) * 50;
        const pct = 10 + (i % 7) * 5;
        const ans = (base * pct) / 100;
        const opts = rotateOptions(`${ans}`, `${ans + 15}`, `${ans - 10}`, `${ans + 25}`, i);
        out.push({
          section: 'quantitative',
          topic: 'Percentages',
          difficulty,
          text: `What is ${pct}% of ${base}?`,
          ...opts,
          explanation: `${pct}% of ${base} = (${pct} / 100) × ${base} = ${ans}.`,
          supportingData: meta,
        });
      } else if (variant === 1) {
        const cp = 400 + (i % 15) * 40;
        const profitPct = 10 + (i % 5) * 5;
        const sp = cp + (cp * profitPct) / 100;
        const opts = rotateOptions(`Rs. ${sp}`, `Rs. ${sp + 20}`, `Rs. ${sp - 20}`, `Rs. ${sp + 45}`, i);
        out.push({
          section: 'quantitative',
          topic: 'Profit & Loss',
          difficulty,
          text: `An item bought for Rs. ${cp} is sold at a ${profitPct}% profit. Find the selling price.`,
          ...opts,
          explanation: `SP = ${cp} × (1 + ${profitPct}/100) = Rs. ${sp}.`,
          supportingData: meta,
        });
      } else {
        const p = 1000 + (i % 10) * 500;
        const r = 4 + (i % 5) * 2;
        const t = 2 + (i % 3);
        const si = (p * r * t) / 100;
        const opts = rotateOptions(`Rs. ${si}`, `Rs. ${si + 50}`, `Rs. ${si - 40}`, `Rs. ${si + 120}`, i);
        out.push({
          section: 'quantitative',
          topic: 'Simple Interest',
          difficulty,
          text: `Find the simple interest on Rs. ${p} at ${r}% per annum for ${t} years.`,
          ...opts,
          explanation: `SI = (${p} × ${r} × ${t}) / 100 = Rs. ${si}.`,
          supportingData: meta,
        });
      }
    } else if (difficulty === 'medium') {
      const variant = i % 2;
      if (variant === 0) {
        const speed = 40 + (i % 8) * 10;
        const hours = 2 + (i % 4);
        const dist = speed * hours;
        const opts = rotateOptions(`${dist} km`, `${dist + 20} km`, `${dist - 15} km`, `${dist + 40} km`, i);
        out.push({
          section: 'quantitative',
          topic: 'Speed, Time & Distance',
          difficulty,
          text: `A server courier travels at ${speed} km/h for ${hours} hours. What distance does it cover?`,
          ...opts,
          explanation: `Distance = Speed × Time = ${speed} × ${hours} = ${dist} km.`,
          supportingData: meta,
        });
      } else {
        const a = 6 + (i % 6) * 2;
        const b = 12 + (i % 5) * 3;
        const combined = Number(((a * b) / (a + b)).toFixed(2));
        const opts = rotateOptions(
          `${combined} days`,
          `${Number((combined + 1.5).toFixed(2))} days`,
          `${Number((combined + 3).toFixed(2))} days`,
          `${Math.max(1, Number((combined - 1.2).toFixed(2)))} days`,
          i
        );
        out.push({
          section: 'quantitative',
          topic: 'Time & Work',
          difficulty,
          text: `Engineer A finishes a module in ${a} days and Engineer B in ${b} days. Working together, how many days will they take?`,
          ...opts,
          explanation: `Combined time = (${a} × ${b}) / (${a} + ${b}) = ${combined} days.`,
          supportingData: meta,
        });
      }
    } else {
      const n = 5 + (i % 5);
      const r = 2 + (i % 2);
      const fact = (x: number): number => (x <= 1 ? 1 : x * fact(x - 1));
      const comb = fact(n) / (fact(r) * fact(n - r));
      const opts = rotateOptions(`${comb}`, `${comb + 4}`, `${comb * 2}`, `${Math.max(1, comb - 3)}`, i);
      out.push({
        section: 'quantitative',
        topic: 'Permutations & Combinations',
        difficulty,
        text: `In how many ways can a team of ${r} engineers be chosen from ${n} candidates? (Case #${i + 1})`,
        ...opts,
        explanation: `C(${n}, ${r}) = ${n}! / (${r}! × ${n - r}!) = ${comb}.`,
        supportingData: meta,
      });
    }
  }
  return out;
}

function generateLogical(count: number): GeneratedQ[] {
  const out: GeneratedQ[] = [];
  for (let i = 0; i < count; i++) {
    const difficulty: 'easy' | 'medium' | 'hard' = i < 84 ? 'easy' : i < 167 ? 'medium' : 'hard';
    const meta = tagMeta(i, difficulty);

    if (difficulty === 'easy') {
      const start = 2 + (i % 9);
      const step = 3 + (i % 7);
      const seq = [start, start + step, start + 2 * step, start + 3 * step, start + 4 * step];
      const ans = start + 5 * step;
      const opts = rotateOptions(`${ans}`, `${ans + step}`, `${ans - 2}`, `${ans + 4}`, i);
      out.push({
        section: 'logical',
        topic: 'Number Series',
        difficulty,
        text: `Find the next term in the series: ${seq.join(', ')}, ?`,
        ...opts,
        explanation: `Each term increases by ${step}. Next term = ${seq[4]} + ${step} = ${ans}.`,
        supportingData: meta,
      });
    } else if (difficulty === 'medium') {
      const k = 2 + (i % 5);
      const t1 = 1 + (i % 4);
      const seq = [t1, t1 + k, t1 + 3 * k, t1 + 6 * k, t1 + 10 * k];
      const ans = t1 + 15 * k;
      const opts = rotateOptions(`${ans}`, `${ans + k}`, `${ans - k}`, `${ans + 2 * k}`, i);
      out.push({
        section: 'logical',
        topic: 'Pattern Recognition',
        difficulty,
        text: `Identify the missing number: ${seq.join(', ')}, ?`,
        ...opts,
        explanation: `Differences increase by ${k} each step (+${k}, +${2 * k}, +${3 * k}, +${4 * k}, +${5 * k}). Answer = ${ans}.`,
        supportingData: meta,
      });
    } else {
      const total = 15 + (i % 15);
      const leftRank = 4 + (i % 7);
      const rightRank = total - leftRank + 1;
      const opts = rotateOptions(`${rightRank}`, `${rightRank + 1}`, `${rightRank - 1}`, `${rightRank + 2}`, i);
      out.push({
        section: 'logical',
        topic: 'Ranking & Order',
        difficulty,
        text: `In a queue of ${total} candidates, Priya is ${leftRank}th from the front. What is her position from the back?`,
        ...opts,
        explanation: `Position from back = ${total} - ${leftRank} + 1 = ${rightRank}.`,
        supportingData: meta,
      });
    }
  }
  return out;
}

function generateVerbal(count: number): GeneratedQ[] {
  const vocabPairs: Array<[string, string, string, string, string]> = [
    ['PRAGMATIC', 'Practical', 'Idealistic', 'Vague', 'Stubborn'],
    ['RESILIENT', 'Adaptable', 'Fragile', 'Rigid', 'Indifferent'],
    ['CONCISE', 'Brief', 'Verbose', 'Ambiguous', 'Redundant'],
    ['MITIGATE', 'Alleviate', 'Aggravate', 'Ignore', 'Postpone'],
    ['UBIQUITOUS', 'Omnipresent', 'Rare', 'Hidden', 'Temporary'],
    ['ELOQUENT', 'Articulate', 'Hesitant', 'Silent', 'Confused'],
    ['SCRUTINIZE', 'Examine closely', 'Overlook', 'Guess', 'Abandon'],
    ['INNOVATIVE', 'Original', 'Conventional', 'Outdated', 'Repetitive'],
    ['COLLABORATE', 'Cooperate', 'Compete', 'Isolate', 'Disrupt'],
    ['METICULOUS', 'Thorough', 'Careless', 'Hasty', 'Superficial'],
  ];

  const out: GeneratedQ[] = [];
  for (let i = 0; i < count; i++) {
    const difficulty: 'easy' | 'medium' | 'hard' = i < 84 ? 'easy' : i < 167 ? 'medium' : 'hard';
    const meta = tagMeta(i, difficulty);
    const [word, syn, w1, w2, w3] = vocabPairs[i % vocabPairs.length];

    if (difficulty === 'easy') {
      const opts = rotateOptions(syn, w1, w2, w3, i);
      out.push({
        section: 'verbal',
        topic: 'Synonyms',
        difficulty,
        text: `Choose the word closest in meaning to "${word}" (Set #${i + 1}):`,
        ...opts,
        explanation: `"${word}" means "${syn}".`,
        supportingData: meta,
      });
    } else if (difficulty === 'medium') {
      const singularSubjects = ['Each of the microservices', 'Neither of the deployments', 'Every engineer on the squad', 'One of the APIs'];
      const subj = singularSubjects[i % singularSubjects.length];
      const opts = rotateOptions(
        `${subj} is configured properly.`,
        `${subj} are configured properly.`,
        `${subj} were configured properly.`,
        `${subj} have configured properly.`,
        i
      );
      out.push({
        section: 'verbal',
        topic: 'Grammar & Usage',
        difficulty,
        text: `Select the grammatically accurate sentence (Set #${i + 1}):`,
        ...opts,
        explanation: `"${subj}" takes a singular verb ("is").`,
        supportingData: meta,
      });
    } else {
      const pct = 20 + (i % 6) * 5;
      const opts = rotateOptions(
        'Total user traffic remained stable during the measurement window.',
        'The engineering team uses TypeScript.',
        'Competitors launched a different color theme.',
        'The office relocated to another city.',
        i
      );
      out.push({
        section: 'verbal',
        topic: 'Critical Reasoning',
        difficulty,
        text: `After deploying an automated triage bot, support backlog fell by ${pct}%. Which assumption is necessary to credit the bot? (Case #${i + 1})`,
        ...opts,
        explanation: `Without stable incoming traffic, a ${pct}% drop could simply reflect lower usage rather than bot effectiveness.`,
        supportingData: meta,
      });
    }
  }
  return out;
}

function generateDataInterpretation(count: number): GeneratedQ[] {
  const out: GeneratedQ[] = [];
  for (let i = 0; i < count; i++) {
    const difficulty: 'easy' | 'medium' | 'hard' = i < 84 ? 'easy' : i < 167 ? 'medium' : 'hard';
    const meta = tagMeta(i, difficulty);

    const q1 = 100 + (i % 10) * 20;
    const q2 = q1 + 40;
    const q3 = q2 + 40;
    const q4 = q3 + 40;
    const tableData = {
      ...meta,
      title: `Quarterly Metrics (Case #${i + 1})`,
      headers: ['Quarter', 'Users (k)', 'Revenue ($k)'],
      rows: [
        ['Q1', q1, q1 * 2],
        ['Q2', q2, q2 * 2],
        ['Q3', q3, q3 * 2],
        ['Q4', q4, q4 * 2],
      ],
    };

    if (difficulty === 'easy') {
      const avg = (q1 + q2 + q3 + q4) / 4;
      const opts = rotateOptions(`${avg}k`, `${avg + 15}k`, `${avg - 15}k`, `${avg + 30}k`, i);
      out.push({
        section: 'data_interpretation',
        topic: 'Table Averages',
        difficulty,
        text: `Based on the quarterly table (Users: ${q1}k, ${q2}k, ${q3}k, ${q4}k), what is the average quarterly user count?`,
        ...opts,
        explanation: `Average = (${q1} + ${q2} + ${q3} + ${q4}) / 4 = ${avg}k.`,
        supportingData: tableData,
      });
    } else if (difficulty === 'medium') {
      const growthPct = Number((((q2 - q1) / q1) * 100).toFixed(2));
      const opts = rotateOptions(
        `${growthPct}%`,
        `${Number((growthPct + 5).toFixed(2))}%`,
        `${Math.max(1, Number((growthPct - 4).toFixed(2)))}%`,
        `${Number((growthPct + 10).toFixed(2))}%`,
        i
      );
      out.push({
        section: 'data_interpretation',
        topic: 'Percentage Growth',
        difficulty,
        text: `Revenue grew from Rs. ${q1 * 2}k in Q1 to Rs. ${q2 * 2}k in Q2. What is the percentage growth?`,
        ...opts,
        explanation: `Growth = ((${q2 * 2} - ${q1 * 2}) / ${q1 * 2}) × 100 = ${growthPct}%.`,
        supportingData: tableData,
      });
    } else {
      const totalRev = (q1 + q2 + q3 + q4) * 2;
      const q4Share = Number((((q4 * 2) / totalRev) * 100).toFixed(2));
      const opts = rotateOptions(
        `${q4Share}%`,
        `${Number((q4Share + 3.5).toFixed(2))}%`,
        `${Number((q4Share - 3.5).toFixed(2))}%`,
        `${Number((q4Share + 7).toFixed(2))}%`,
        i
      );
      out.push({
        section: 'data_interpretation',
        topic: 'Revenue Share',
        difficulty,
        text: `What percentage of total annual revenue (Rs. ${totalRev}k) was generated in Q4 (Rs. ${q4 * 2}k)?`,
        ...opts,
        explanation: `Q4 share = (${q4 * 2} / ${totalRev}) × 100 = ${q4Share}%.`,
        supportingData: tableData,
      });
    }
  }
  return out;
}

/* ══════════════════════════════════════════════════════════════════════════ */
/* Reference data                                                               */
/* ══════════════════════════════════════════════════════════════════════════ */

const SECTION_BY_KEY: Record<GeneratedQ["section"], TestSection> = {
  quantitative: "QUANTITATIVE",
  logical: "LOGICAL",
  verbal: "VERBAL",
  data_interpretation: "DATA_INTERPRETATION",
};

const DIFFICULTY_BY_KEY: Record<GeneratedQ["difficulty"], PrepDifficulty> = {
  easy: "EASY",
  medium: "MEDIUM",
  hard: "HARD",
};

const CATEGORIES = [
  { slug: "aptitude", name: "Aptitude", description: "Quantitative, logical, verbal and data interpretation.", order: 1 },
  { slug: "technical", name: "Technical", description: "Core computer science and role-specific fundamentals.", order: 2 },
  { slug: "hr", name: "HR and behavioural", description: "Motivation, teamwork and situational judgement.", order: 3 },
];

const COMPANY_DATA = [
  {
    name: "Google",
    industry: "Technology",
    description: "Search, cloud, AI and large-scale distributed systems.",
    interviewStyle:
      "Algorithms and data structures under time pressure, scalability reasoning, clean code and edge cases, plus behavioural signals on collaboration and ambiguity.",
  },
  {
    name: "Amazon",
    industry: "Cloud and e-commerce",
    description: "AWS infrastructure, retail platforms and logistics.",
    interviewStyle:
      "Leans heavily on the Leadership Principles — customer obsession, ownership, dive deep — answered as STAR stories, alongside scalable backend design.",
  },
  {
    name: "Microsoft",
    industry: "Enterprise and cloud",
    description: "Azure, developer tools, productivity software and AI.",
    interviewStyle:
      "Collaborative problem solving, growth mindset, data structures, and maintainable object-oriented design.",
  },
  {
    name: "TCS / Infosys",
    industry: "IT services",
    description: "Enterprise consulting, software engineering and digital transformation.",
    interviewStyle:
      "Core CS fundamentals (DBMS, SQL, OOP, operating systems), aptitude, a clear explanation of your own projects, and adaptability.",
  },
  {
    name: "Startup / product",
    industry: "High-growth tech",
    description: "Fast-paced product engineering teams.",
    interviewStyle:
      "Practical full-stack ownership, trade-offs, shipping speed, debugging, and depth on one project you took end to end.",
  },
];

const ROLE_DATA = [
  {
    title: "Software Engineer",
    description: "Builds and scales backend or full-stack services, APIs and distributed applications.",
    keySkills: ["Python", "Java", "Data structures", "Algorithms", "REST APIs", "SQL", "System design"],
    levels: ["FRESHER", "JUNIOR", "MID", "SENIOR"] as const,
  },
  {
    title: "Full Stack Developer",
    description: "Designs responsive interfaces and the reliable APIs behind them.",
    keySkills: ["React", "TypeScript", "Node.js", "PostgreSQL", "Docker"],
    levels: ["FRESHER", "JUNIOR", "MID"] as const,
  },
  {
    title: "AI / ML Engineer",
    description: "Develops machine learning pipelines, retrieval-augmented generation and model evaluation.",
    keySkills: ["Python", "PyTorch", "NLP", "RAG", "Vector databases", "scikit-learn", "LLM evaluation"],
    levels: ["FRESHER", "JUNIOR", "MID", "SENIOR"] as const,
  },
  {
    title: "Data Analyst",
    description: "Analyses structured data, builds dashboards and communicates what the numbers mean.",
    keySkills: ["SQL", "Python", "pandas", "Statistics", "Visualisation"],
    levels: ["FRESHER", "JUNIOR", "MID"] as const,
  },
  {
    title: "Data Engineer",
    description: "Builds the pipelines and models that analysts and models depend on.",
    keySkills: ["SQL", "Spark", "Airflow", "Kafka", "Data modelling", "dbt"],
    levels: ["JUNIOR", "MID", "SENIOR"] as const,
  },
  {
    title: "Cloud / DevOps Engineer",
    description: "Runs the platform: provisioning, delivery pipelines, observability and cost.",
    keySkills: ["AWS", "Terraform", "Kubernetes", "CI/CD", "Linux", "Observability"],
    levels: ["JUNIOR", "MID", "SENIOR"] as const,
  },
  {
    title: "Cybersecurity Analyst",
    description: "Detects, triages and responds to threats, and hardens what can be hardened.",
    keySkills: ["SIEM", "Threat detection", "Incident response", "Networking", "Linux", "Scripting"],
    levels: ["FRESHER", "JUNIOR", "MID"] as const,
  },
  {
    title: "Embedded / IoT Engineer",
    description: "Architects firmware, sensor integration, telemetry and hardware-software debugging.",
    keySkills: ["C", "C++", "ESP32", "Microcontrollers", "MQTT", "I2C", "SPI"],
    levels: ["FRESHER", "JUNIOR", "MID"] as const,
  },
];

type BankQuestion = {
  type: "TECHNICAL" | "HR" | "MANAGERIAL" | "MIXED";
  text: string;
  topic: string;
  difficulty: PrepDifficulty;
  domainTags?: string[];
};

/**
 * Opening questions. The AI asks follow-ups from a student's answer, so this
 * bank sets the direction of a round rather than filling it — an admin tops it
 * up per domain from Admin → Interview prep.
 */
const QUESTION_BANK: BankQuestion[] = [
  // ── Technical: fundamentals ────────────────────────────────────────────
  { type: "TECHNICAL", text: "Explain how indexing works in a relational database, and when an index can hurt write performance.", topic: "Databases", difficulty: "MEDIUM" },
  { type: "TECHNICAL", text: "What is the difference between REST and GraphQL, and when would you choose each?", topic: "APIs", difficulty: "MEDIUM" },
  { type: "TECHNICAL", text: "Walk me through what happens between typing a URL and the page appearing.", topic: "Web fundamentals", difficulty: "EASY" },
  { type: "TECHNICAL", text: "What is a race condition? Describe one you have had to reason about.", topic: "Concurrency", difficulty: "MEDIUM" },
  { type: "TECHNICAL", text: "When would you denormalise a schema, and what do you give up by doing it?", topic: "Databases", difficulty: "HARD" },
  { type: "TECHNICAL", text: "Explain the difference between processes and threads, and when each is the right unit of work.", topic: "Operating systems", difficulty: "MEDIUM" },
  { type: "TECHNICAL", text: "How does HTTPS protect a request, and what does it not protect?", topic: "Security", difficulty: "MEDIUM" },
  { type: "TECHNICAL", text: "What does idempotency mean for an API, and which of your endpoints need it?", topic: "APIs", difficulty: "HARD" },
  { type: "TECHNICAL", text: "Describe the time and space complexity of the approach you would take to find duplicates in a large list.", topic: "Algorithms", difficulty: "EASY" },
  { type: "TECHNICAL", text: "How would you debug a service that is slow only in production?", topic: "Debugging", difficulty: "HARD" },

  // ── Technical: domain-tagged ───────────────────────────────────────────
  { type: "TECHNICAL", text: "How would you design a pipeline that ingests two million events a day and serves hourly aggregates?", topic: "Data engineering", difficulty: "HARD", domainTags: ["data-engineering"] },
  { type: "TECHNICAL", text: "Explain overfitting, and three ways you would detect it before deploying a model.", topic: "Machine learning", difficulty: "MEDIUM", domainTags: ["ai-ml"] },
  { type: "TECHNICAL", text: "What is retrieval-augmented generation, and where does it fail?", topic: "LLMs", difficulty: "HARD", domainTags: ["ai-ml"] },
  { type: "TECHNICAL", text: "A user reports slow page loads. Take me through how you would narrow it down in the browser.", topic: "Frontend performance", difficulty: "MEDIUM", domainTags: ["full-stack"] },
  { type: "TECHNICAL", text: "How do you keep secrets out of a container image and out of version control?", topic: "Cloud security", difficulty: "MEDIUM", domainTags: ["cloud-computing", "cybersecurity"] },
  { type: "TECHNICAL", text: "Walk me through triaging an alert that says a host is beaconing to an unknown domain.", topic: "Incident response", difficulty: "HARD", domainTags: ["cybersecurity"] },
  { type: "TECHNICAL", text: "Explain the difference between symmetric and asymmetric encryption, with a use for each.", topic: "Cryptography", difficulty: "EASY", domainTags: ["cybersecurity", "blockchain"] },
  { type: "TECHNICAL", text: "What makes a smart contract expensive to run, and how would you reduce that cost?", topic: "Smart contracts", difficulty: "HARD", domainTags: ["blockchain"] },
  { type: "TECHNICAL", text: "How would you get telemetry off a battery-powered sensor that is offline most of the day?", topic: "IoT architecture", difficulty: "MEDIUM", domainTags: ["iot"] },
  { type: "TECHNICAL", text: "What does a SQL window function do that GROUP BY cannot?", topic: "SQL", difficulty: "MEDIUM", domainTags: ["data-analysis", "data-engineering"] },

  // ── HR and behavioural ─────────────────────────────────────────────────
  { type: "HR", text: "Tell me about a time you received critical feedback. What did you do with it?", topic: "Growth mindset", difficulty: "EASY" },
  { type: "HR", text: "Walk me through a project you are proud of. What was your part in it?", topic: "Ownership", difficulty: "EASY" },
  { type: "HR", text: "Describe a time you disagreed with a teammate. How did it end?", topic: "Collaboration", difficulty: "MEDIUM" },
  { type: "HR", text: "Tell me about something you shipped that did not work. What did you learn?", topic: "Failure", difficulty: "MEDIUM" },
  { type: "HR", text: "Why this role, and why now?", topic: "Motivation", difficulty: "EASY" },
  { type: "HR", text: "How do you decide what to work on when everything is urgent?", topic: "Prioritisation", difficulty: "MEDIUM" },
  { type: "HR", text: "Tell me about a time you had to learn something unfamiliar quickly.", topic: "Learning", difficulty: "EASY" },
  { type: "HR", text: "Where do you want to be in three years, and what are you doing about it?", topic: "Career goals", difficulty: "EASY" },
  { type: "HR", text: "Describe a time you asked for help. What made you decide to?", topic: "Self-awareness", difficulty: "MEDIUM" },
  { type: "HR", text: "What is something you changed your mind about this year?", topic: "Self-awareness", difficulty: "HARD" },

  // ── Managerial and situational ─────────────────────────────────────────
  { type: "MANAGERIAL", text: "You are two days from a deadline and a third of the work is left. What do you do?", topic: "Delivery", difficulty: "MEDIUM" },
  { type: "MANAGERIAL", text: "A teammate is consistently missing their commitments. How do you handle it?", topic: "People", difficulty: "HARD" },
  { type: "MANAGERIAL", text: "Describe a decision you made with incomplete information.", topic: "Judgement", difficulty: "MEDIUM" },
  { type: "MANAGERIAL", text: "How would you explain a technical trade-off to someone non-technical who has to approve it?", topic: "Communication", difficulty: "MEDIUM" },
  { type: "MANAGERIAL", text: "Production is down and the cause is unclear. Who do you tell, and in what order?", topic: "Incident command", difficulty: "HARD" },
  { type: "MANAGERIAL", text: "You inherit a codebase with no tests. What are your first three moves?", topic: "Technical strategy", difficulty: "HARD" },
];

/** Starter knowledge for retrieval. Admins add to this from the admin area. */
const KNOWLEDGE: { title: string; topic: string; type: BankQuestion["type"] | null; content: string; sourceUrl?: string }[] = [
  {
    title: "Answering behavioural questions with STAR",
    topic: "Interview technique",
    type: "HR",
    content:
      "STAR keeps a behavioural answer from wandering. Situation: one or two sentences of context — when, where, who. " +
      "Task: what specifically was yours to do, not the team's. Action: the steps you personally took, in order, including " +
      "what you considered and rejected. Result: what changed, with a number where one exists, and what you would do " +
      "differently. Most answers fail at Task and Action: candidates say 'we' when the interviewer is trying to work out " +
      "what they did. Aim for ninety seconds. Have three stories ready that each cover conflict, failure and ownership, " +
      "because most behavioural questions are a rephrasing of one of those.",
  },
  {
    title: "A checklist for system design rounds",
    topic: "System design",
    type: "TECHNICAL",
    content:
      "Spend the first five minutes on requirements, not boxes. Functional: what must it do, for whom, at what scale. " +
      "Non-functional: latency target, availability target, consistency needs, read-to-write ratio, retention. Then do " +
      "capacity estimates out loud — requests per second, storage per year, bandwidth — because they drive every later " +
      "choice. Next the API surface, then the data model, then the components. Finish with bottlenecks: what breaks first " +
      "as traffic grows tenfold, and what you would add (cache, read replica, queue, shard) at that point. Say what you " +
      "are trading away each time. Interviewers are listening for trade-offs, not for the one right diagram.",
  },
  {
    title: "Explaining your own project without losing the room",
    topic: "Interview technique",
    type: "MIXED",
    content:
      "Open with the problem and who had it, not the stack. Then your role in one sentence. Then the two or three decisions " +
      "that were genuinely yours, with the alternative you rejected and why. Then the result, with a number if you have one " +
      "— users, latency, cost, marks. Then what broke, and what you would change. Expect the interviewer to pick the one " +
      "part you glossed over, so know the weakest part of your own project better than the strongest. If the project was " +
      "coursework or a clone, say so plainly and talk about what you added beyond the tutorial.",
  },
  {
    title: "What interviewers mean by fundamentals",
    topic: "Technical preparation",
    type: "TECHNICAL",
    content:
      "For fresher roles in India most technical rounds draw from five areas. Data structures and algorithms: arrays, " +
      "strings, hash maps, stacks, queues, trees, graphs, sorting, binary search, and complexity analysis you can state " +
      "without hesitating. Databases: normalisation, joins, indexes, transactions, ACID, and writing a query with a GROUP " +
      "BY and a HAVING. Operating systems: processes versus threads, scheduling, deadlock, virtual memory. Networking: the " +
      "layers, TCP versus UDP, DNS, HTTP methods and status codes, what TLS does. Object-oriented programming: the four " +
      "principles with an example of each from your own code, not from a textbook.",
  },
  {
    title: "Questions worth asking at the end",
    topic: "Interview technique",
    type: "HR",
    content:
      "Ending with 'no questions' reads as indifference. Ask about the work: what does the first ninety days look like, " +
      "what is the team's biggest constraint right now, how do changes reach production, who reviews code. Ask about " +
      "growth: what separates someone doing well here from someone struggling. Avoid asking anything answered on the " +
      "careers page, and leave salary and leave policy to the recruiter rather than the panel.",
  },
];

/* ══════════════════════════════════════════════════════════════════════════ */
/* Seed                                                                         */
/* ══════════════════════════════════════════════════════════════════════════ */

async function seedCategories() {
  for (const category of CATEGORIES) {
    await db.testCategory.upsert({
      where: { slug: category.slug },
      update: { name: category.name, description: category.description, order: category.order, isActive: true },
      create: { ...category, isActive: true },
    });
  }
  console.log(`  categories: ${CATEGORIES.length}`);
}

async function seedAptitude() {
  const category = await db.testCategory.findUniqueOrThrow({ where: { slug: "aptitude" } });

  const generated: GeneratedQ[] = [
    ...generateQuantitative(250),
    ...generateLogical(250),
    ...generateVerbal(250),
    ...generateDataInterpretation(250),
  ];

  // Generated questions carry no admin edits, so replacing them wholesale is safe.
  // Answers given to the old rows are kept: TestAttempt snapshots its own paper.
  await db.testQuestion.deleteMany({ where: { categoryId: category.id } });

  const rows = generated.map((q) => ({
    categoryId: category.id,
    section: SECTION_BY_KEY[q.section],
    topic: q.topic,
    text: q.text,
    optionA: q.optionA,
    optionB: q.optionB,
    optionC: q.optionC,
    optionD: q.optionD,
    correctOption: q.correctOption as AnswerOption,
    explanation: q.explanation,
    supportingData: q.supportingData as object,
    difficulty: DIFFICULTY_BY_KEY[q.difficulty],
    minutes: q.section === "data_interpretation" ? 2 : 1,
    isActive: true,
  }));

  for (let i = 0; i < rows.length; i += 200) {
    await db.testQuestion.createMany({ data: rows.slice(i, i + 200) });
  }

  const byDifficulty = await db.testQuestion.groupBy({
    by: ["difficulty"],
    where: { categoryId: category.id },
    _count: { _all: true },
  });
  console.log(
    `  aptitude questions: ${rows.length} (${byDifficulty.map((d) => `${d.difficulty.toLowerCase()} ${d._count._all}`).join(", ")})`,
  );
}

async function seedCompaniesAndRoles() {
  const companies = [];
  for (const company of COMPANY_DATA) {
    companies.push(
      await db.interviewCompany.upsert({
        where: { name: company.name },
        update: company,
        create: { ...company, isActive: true },
      }),
    );
  }

  for (const role of ROLE_DATA) {
    const data = { ...role, levels: [...role.levels] };
    await db.interviewRole.upsert({
      where: { title: role.title },
      update: { ...data, companies: { set: companies.map((c) => ({ id: c.id })) } },
      create: { ...data, isActive: true, companies: { connect: companies.map((c) => ({ id: c.id })) } },
    });
  }
  console.log(`  companies: ${companies.length}, roles: ${ROLE_DATA.length}`);
  return companies;
}

async function seedQuestionBank() {
  await db.interviewQuestion.deleteMany({ where: { isSample: true } });
  const existing = await db.interviewQuestion.count();
  if (existing > 0) {
    console.log(`  interview questions: ${existing} already present, left alone`);
    return;
  }
  await db.interviewQuestion.createMany({
    data: QUESTION_BANK.map((q) => ({
      type: q.type,
      text: q.text,
      topic: q.topic,
      domainTags: q.domainTags ?? [],
      difficulty: q.difficulty,
      isActive: true,
    })),
  });
  console.log(`  interview questions: ${QUESTION_BANK.length}`);
}

async function seedKnowledge() {
  // Title is the natural key here, but admins may rename a document, so it is
  // not unique in the schema — hence a lookup rather than an upsert.
  for (const item of KNOWLEDGE) {
    const fields = {
      topic: item.topic,
      type: item.type,
      content: item.content,
      sourceUrl: item.sourceUrl ?? null,
    };
    const existing = await db.interviewKnowledge.findFirst({ where: { title: item.title }, select: { id: true } });
    if (existing) {
      await db.interviewKnowledge.update({ where: { id: existing.id }, data: fields });
    } else {
      await db.interviewKnowledge.create({ data: { title: item.title, ...fields, isActive: true } });
    }
  }
  console.log(`  knowledge documents: ${KNOWLEDGE.length} (run \`npm run prep:reindex\` to make them searchable)`);
}

async function seedAiConfig() {
  const existing = await db.interviewAiConfig.findFirst({ where: { isActive: true } });
  if (existing) {
    console.log("  AI config: already set, left alone");
    return;
  }
  await db.interviewAiConfig.create({
    data: {
      technicalRubricWeights: { technicalAccuracy: 0.35, problemSolving: 0.25, depth: 0.2, clarity: 0.2 },
      hrRubricWeights: { communication: 0.3, structure: 0.25, selfAwareness: 0.2, roleFit: 0.25 },
    },
  });
  console.log("  AI config: created with default rubric weights");
}

/* -------------------------------------------------------------------------- */
/* Prep packs                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Ready-made papers.
 *
 * Every topic named here exists in the seeded bank — a pack whose topics match
 * nothing produces an empty paper and a confusing error, so these are checked
 * against the bank after seeding rather than written from memory.
 */
const PACK_DATA = [
  {
    slug: "service-company-aptitude",
    name: "Service company aptitude",
    tagline: "The TCS/Infosys-style written round, timed as they run it",
    description:
      "Thirty questions across quantitative, logical and verbal in thirty minutes, with negative marking on. This is the shape of the first filter at most mass-recruiting service companies.",
    companyName: "TCS / Infosys",
    sections: ["QUANTITATIVE", "LOGICAL", "VERBAL"],
    difficulties: [],
    questionCount: 30,
    durationMinutes: 30,
    negativeMarking: true,
    interviewType: "MIXED",
    topics: [],
    sortOrder: 1,
  },
  {
    slug: "product-company-quant",
    name: "Product company quant",
    tagline: "Harder quantitative, fewer questions, more thinking time",
    description:
      "Twenty hard quantitative and data-interpretation questions in thirty minutes. Product companies ask fewer questions but expect you to reason, not recall.",
    companyName: "Google",
    sections: ["QUANTITATIVE", "DATA_INTERPRETATION"],
    difficulties: ["HARD"],
    questionCount: 20,
    durationMinutes: 30,
    negativeMarking: true,
    interviewType: "TECHNICAL",
    topics: [],
    sortOrder: 2,
  },
  {
    slug: "arithmetic-fundamentals",
    name: "Arithmetic fundamentals",
    tagline: "Percentages, profit and loss, interest, time and work",
    description:
      "The four topics that carry most of the marks in any aptitude paper. No negative marking — this one is for learning, not for scoring.",
    companyName: null,
    sections: ["QUANTITATIVE"],
    difficulties: [],
    questionCount: 20,
    durationMinutes: 25,
    negativeMarking: false,
    interviewType: null,
    topics: ["Percentages", "Profit & Loss", "Simple Interest", "Time & Work", "Speed, Time & Distance"],
    sortOrder: 3,
  },
  {
    slug: "data-interpretation-drill",
    name: "Data interpretation drill",
    tagline: "Tables and charts under time pressure",
    description:
      "Fifteen questions built on tables and figures. The arithmetic is easy; reading the table quickly is the skill being tested.",
    companyName: null,
    sections: ["DATA_INTERPRETATION"],
    difficulties: [],
    questionCount: 15,
    durationMinutes: 20,
    negativeMarking: true,
    interviewType: null,
    topics: [],
    sortOrder: 4,
  },
  {
    slug: "verbal-and-reasoning",
    name: "Verbal and reasoning",
    tagline: "The half of the paper people skip practising",
    description:
      "Synonyms, grammar, critical reasoning and pattern recognition. Usually the cheapest marks in the paper and the ones candidates leave on the table.",
    companyName: null,
    sections: ["VERBAL", "LOGICAL"],
    difficulties: [],
    questionCount: 25,
    durationMinutes: 25,
    negativeMarking: true,
    interviewType: "HR",
    topics: [],
    sortOrder: 5,
  },
] as const;

async function seedPacks(companies: { id: string; name: string }[]) {
  const byName = new Map(companies.map((c) => [c.name, c.id]));
  let written = 0;

  for (const pack of PACK_DATA) {
    // A pack naming topics the bank does not have would build an empty paper.
    if (pack.topics.length > 0) {
      const found = await db.testQuestion.count({ where: { topic: { in: [...pack.topics] }, isActive: true } });
      if (found === 0) {
        console.warn(`  ! skipped "${pack.name}" — none of its topics are in the bank`);
        continue;
      }
    }

    const data = {
      name: pack.name,
      tagline: pack.tagline,
      description: pack.description,
      companyId: pack.companyName ? (byName.get(pack.companyName) ?? null) : null,
      categorySlug: "aptitude",
      sections: [...pack.sections] as never,
      difficulties: [...pack.difficulties] as never,
      questionCount: pack.questionCount,
      durationMinutes: pack.durationMinutes,
      negativeMarking: pack.negativeMarking,
      interviewType: pack.interviewType as never,
      topics: [...pack.topics],
      sortOrder: pack.sortOrder,
      isActive: true,
      isSample: true,
    };

    await db.prepPack.upsert({ where: { slug: pack.slug }, create: { slug: pack.slug, ...data }, update: data });
    written += 1;
  }

  console.log(`  packs: ${written}`);
}

async function main() {
  console.log("Seeding interview prep…");
  await seedCategories();
  await seedAptitude();
  const companies = await seedCompaniesAndRoles();
  await seedQuestionBank();
  await seedKnowledge();
  await seedAiConfig();
  await seedPacks(companies);
  console.log("Done.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
