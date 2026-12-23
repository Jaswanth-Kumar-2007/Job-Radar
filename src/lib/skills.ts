// Skill + seniority extraction from job text. Pure functions, shared by the scraper and the API.

// [canonical name, ...aliases]. Matching is case-insensitive on word boundaries; ambiguous short names need explicit aliases.
const RAW: string[][] = [
  // languages
  ["Python"], ["Java"], ["JavaScript", "js", "ecmascript"], ["TypeScript"], ["C++", "cpp"], ["C#", "csharp"], ["Go", "golang"], ["Rust"], ["Kotlin"], ["Swift"],
  ["Scala"], ["Ruby"], ["PHP"], ["Perl"], ["R programming", "r language"], ["MATLAB"], ["SQL"], ["Bash", "shell scripting"], ["OCaml"], ["Haskell"], ["Elixir"], ["Dart"], ["Objective-C"], ["Lua"], ["Julia"], ["COBOL"], ["Solidity"], ["Verilog"], ["VHDL"], ["Assembly"], ["HTML"], ["CSS", "sass", "scss"],
  // web / frameworks
  ["React", "react.js", "reactjs"], ["Next.js", "nextjs"], ["Angular", "angularjs"], ["Vue", "vue.js", "vuejs"], ["Svelte"], ["Node.js", "nodejs"], ["Express", "express.js"], ["Django"], ["Flask"], ["FastAPI"],
  ["Spring", "spring boot"], [".NET", "dotnet", "asp.net"], ["Rails", "ruby on rails"], ["Laravel"], ["GraphQL"], ["REST APIs", "restful", "rest api"], ["gRPC"], ["Redux"], ["Tailwind"], ["Flutter"], ["React Native"], ["Android"], ["iOS"], ["SwiftUI"], ["WebAssembly", "wasm"], ["jQuery"],
  // data / ML
  ["Machine Learning", "ml engineer"], ["Deep Learning"], ["NLP", "natural language processing"], ["Computer Vision"], ["LLMs", "large language models", "llm"], ["Generative AI", "genai", "gen ai"], ["PyTorch"], ["TensorFlow"], ["scikit-learn", "sklearn"], ["Pandas"], ["NumPy"], ["Spark", "pyspark", "apache spark"], ["Hadoop"], ["Kafka", "apache kafka"], ["Airflow"], ["dbt"], ["Snowflake"], ["Databricks"], ["BigQuery"], ["Redshift"], ["Tableau"], ["Power BI", "powerbi"], ["Looker"], ["Excel"], ["ETL"], ["Data Modeling"], ["Statistics"], ["A/B Testing", "experimentation"], ["Reinforcement Learning"], ["MLOps"], ["Hugging Face", "huggingface"], ["LangChain"], ["RAG", "retrieval augmented generation"],
  // infra / cloud / devops
  ["AWS", "amazon web services"], ["Azure"], ["GCP", "google cloud"], ["Kubernetes", "k8s"], ["Docker"], ["Terraform"], ["Ansible"], ["Jenkins"], ["CI/CD", "continuous integration"], ["GitHub Actions"], ["GitLab"], ["Linux"], ["Unix"], ["Computer Networking", "tcp/ip", "network engineering", "routing and switching"], ["DNS"], ["Prometheus"], ["Grafana"], ["Datadog"], ["Splunk"], ["Serverless", "lambda"], ["Microservices"], ["Distributed Systems"], ["System Design"], ["Observability"], ["SRE", "site reliability"], ["DevOps"], ["Helm"], ["Istio"], ["Nginx"], ["OpenStack"], ["VMware"], ["Cloud Computing"],
  // databases
  ["PostgreSQL", "postgres"], ["MySQL"], ["MongoDB"], ["Redis"], ["Elasticsearch", "opensearch"], ["Cassandra"], ["DynamoDB"], ["Oracle DB", "oracle database", "pl/sql"], ["SQL Server", "mssql", "t-sql"], ["SQLite"], ["Neo4j"], ["NoSQL"],
  // quant / low latency / systems
  ["Low Latency", "low-latency", "ultra-low latency"], ["Multithreading", "concurrency"], ["FPGA"], ["Quantitative Research", "quantitative analysis"], ["Algorithmic Trading", "algo trading"], ["Market Making"], ["Derivatives"], ["Options Pricing", "options trading"], ["Risk Management"], ["Probability", "stochastic"], ["Time Series"], ["Numerical Methods"], ["Linear Algebra"], ["Embedded Systems", "embedded"], ["RTOS"], ["Firmware"], ["Compilers"], ["Operating Systems"], ["Computer Architecture"], ["CUDA"], ["HPC", "high performance computing"], ["Algorithms", "data structures"], ["OOP", "object-oriented"], ["Git"], ["Agile", "scrum"], ["TDD", "test-driven"],
  // security / qa / misc eng
  ["Cybersecurity", "information security", "infosec"], ["Penetration Testing", "pentest"], ["SIEM"], ["IAM"], ["Cryptography"], ["Application Security", "appsec"], ["Selenium"], ["Cypress"], ["Test Automation", "qa automation"], ["JUnit"], ["Postman"], ["JIRA"],
  // enterprise / business
  ["SAP"], ["Salesforce"], ["ServiceNow"], ["Workday"], ["Oracle ERP", "oracle fusion", "oracle ebs"], ["Dynamics 365"], ["ERP"], ["CRM"], ["Power Platform"], ["Mainframe"], ["Informatica"], ["Business Analysis", "business analyst"], ["Product Management"], ["Project Management", "pmp"], ["Stakeholder Management"], ["Financial Modeling"], ["Accounting"], ["Auditing"], ["Budgeting", "forecasting"], ["Supply Chain"], ["Procurement"], ["Sales"], ["Account Management"], ["Customer Success"], ["Marketing"], ["SEO"], ["Content Writing"], ["Recruiting", "talent acquisition"], ["Human Resources", "hr business partner"], ["Legal"], ["Compliance"], ["UX Design", "user experience"], ["UI Design"], ["Figma"], ["Photoshop"],
];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const SKILLS = RAW.map(([name, ...aliases]) => {
  const names = [name, ...aliases];
  // custom word boundaries: letters/digits/+/#/. must not touch the match on either side
  const alt = names.map((n) => esc(n)).join("|");
  return { name, re: new RegExp(`(?<![A-Za-z0-9+#])(?:${alt})(?![A-Za-z0-9+#]|\\.[A-Za-z])`, "i"), caseSensitive: name === "Go" || name === "R programming" };
});
// short/ambiguous names must appear in their canonical casing ("Go" the language, not the verb)
const STRICT: Record<string, RegExp> = {
  Go: /(?<![A-Za-z0-9+#])(?:Golang|Go)(?=[,;/)\s]*(?:\(|,|;|and |or |\/|programming|developer|experience|language))/,
  "R programming": /(?<![A-Za-z0-9])R(?:\s+programming|\s+language|,\s*Python|\/Python)|\bPython,?\s+(?:and\s+)?R\b/,
  Sales: /\bsales\b/i, Legal: /\blegal\b/i, Spring: /\bSpring\b(?:\s+(?:Boot|Framework|MVC|Cloud))?/,
};

export const SKILL_NAMES = SKILLS.map((s) => s.name);
const canon = new Map(SKILL_NAMES.map((n) => [n.toLowerCase(), n]));
export const canonicalSkill = (s: string) => canon.get(s.toLowerCase().trim());

export function extractSkills(text?: string | null, max = 14): string[] {
  if (!text) return [];
  const hay = text.slice(0, 20_000);
  const hits: { name: string; n: number }[] = [];
  for (const s of SKILLS) {
    let n = 0;
    if (STRICT[s.name]) { const m = hay.match(new RegExp(STRICT[s.name].source, STRICT[s.name].flags.includes("g") ? STRICT[s.name].flags : STRICT[s.name].flags + "g")); n = m?.length ?? 0; }
    else { const m = hay.match(new RegExp(s.re.source, "gi")); n = m?.length ?? 0; }
    if (n) hits.push({ name: s.name, n });
  }
  return hits.sort((a, b) => b.n - a.n).slice(0, max).map((h) => h.name);
}

export type Level = "internship" | "entry" | "mid" | "senior" | "lead";
export function detectLevel(title: string, description?: string | null): Level {
  const t = title.toLowerCase();
  if (/\b(intern|internship|co-?op|apprentice|trainee|working student|summer analyst|werkstudent)\b/.test(t)) return "internship";
  if (/\b(vp|vice president|director|head of|chief|principal|distinguished|fellow|staff|architect|manager|lead|leader)\b/.test(t)) return /\b(manager|lead)\b/.test(t) && !/\b(director|head|vp|vice president|chief|principal|staff)\b/.test(t) ? "lead" : "senior";
  if (/\b(senior|sr\.?|iii|iv|expert)\b/.test(t)) return "senior";
  if (/\b(graduate|new grad|entry[- ]level|junior|jr\.?|fresher|early career|campus|university|apprentice|associate software|analyst i|engineer i|developer i|sde[- ]?1|l3)\b/.test(t) || /\b(i|1)$/.test(t.trim())) return "entry";
  const d = (description ?? "").slice(0, 3000).toLowerCase();
  const yrs = /(\d{1,2})\s*\+?\s*(?:-|to|–)?\s*(?:\d{1,2})?\s*\+?\s*years?/.exec(d);
  if (yrs) { const n = Number(yrs[1]); if (n >= 8) return "senior"; if (n <= 1 && /\b(0|1)\s*(?:-|to|–)\s*\d|fresh|no experience required/.test(d)) return "entry"; }
  return "mid";
}
export const LEVEL_LABEL: Record<string, string> = { internship: "Internship", entry: "Entry / New grad", mid: "Mid level", senior: "Senior", lead: "Lead / Manager" };
