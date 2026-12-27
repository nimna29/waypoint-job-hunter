/**
 * The skill dictionary the ATS matcher runs on.
 *
 * Why a curated list rather than "pull the frequent n-grams out of the advert":
 * a naive n-gram pass on a UK job advert returns "the successful candidate",
 * "our people" and "great user experience", and then reports the CV is missing
 * them. A recruiter's ATS is configured against a requisition skill list, so
 * this models the same thing - a controlled vocabulary, with the aliases that
 * let "M365", "Microsoft 365" and "Office 365" count as one requirement.
 *
 * `weight` is the intrinsic pull of the term before the job advert has its say.
 * Where the term appears in the advert (essential / responsibilities /
 * desirable) multiplies it - see score.ts. So a named product in an Essential
 * list outranks the same product in a nice-to-have list, which is exactly how a
 * recruiter screens.
 *
 * Anything genuinely new to a posting - "Halo ITSM", "ElectroNeek" - is picked
 * up by the unknown-product pass in score.ts, so the dictionary does not have to
 * be exhaustive to be useful. Add terms here when a real posting proves a gap.
 */

export type SkillGroup =
  | "language"
  | "frontend"
  | "backend"
  | "database"
  | "cloud"
  | "devops"
  | "security"
  | "data"
  | "itsupport"
  | "network"
  | "service"
  | "method"
  | "soft"
  | "qualification";

export type Skill = {
  /** Canonical name, shown in the report. */
  term: string;
  /** Extra spellings. Matched case-insensitively, hyphens already normalised. */
  aliases?: string[];
  /** 3 = named product or hard skill, 2 = technical concept, 1 = behaviour. */
  weight: 1 | 2 | 3;
  group: SkillGroup;
};

export const SKILLS: Skill[] = [
  // ---------------------------------------------------------------- languages
  { term: "JavaScript", aliases: ["js", "ecmascript", "es6"], weight: 3, group: "language" },
  { term: "TypeScript", aliases: ["ts"], weight: 3, group: "language" },
  { term: "Python", weight: 3, group: "language" },
  { term: "Java", weight: 3, group: "language" },
  { term: "C#", aliases: ["c sharp", "csharp"], weight: 3, group: "language" },
  { term: "C++", aliases: ["cpp"], weight: 3, group: "language" },
  { term: "C", weight: 2, group: "language" },
  { term: "PHP", weight: 3, group: "language" },
  { term: "Go", aliases: ["golang"], weight: 3, group: "language" },
  { term: "Rust", weight: 3, group: "language" },
  { term: "Ruby", weight: 3, group: "language" },
  { term: "Swift", weight: 3, group: "language" },
  { term: "Kotlin", weight: 3, group: "language" },
  { term: "Scala", weight: 3, group: "language" },
  { term: "R", weight: 2, group: "language" },
  { term: "MATLAB", weight: 2, group: "language" },
  { term: "Perl", weight: 2, group: "language" },
  { term: "VBA", aliases: ["visual basic"], weight: 2, group: "language" },
  { term: "Dart", weight: 2, group: "language" },
  { term: "HTML", aliases: ["html5"], weight: 2, group: "frontend" },
  { term: "CSS", aliases: ["css3"], weight: 2, group: "frontend" },
  { term: "SQL", weight: 3, group: "database" },

  // ----------------------------------------------------------------- frontend
  { term: "React", aliases: ["react.js", "reactjs"], weight: 3, group: "frontend" },
  { term: "Angular", aliases: ["angularjs"], weight: 3, group: "frontend" },
  { term: "Vue.js", aliases: ["vue", "vuejs"], weight: 3, group: "frontend" },
  { term: "Next.js", aliases: ["nextjs"], weight: 3, group: "frontend" },
  { term: "Svelte", weight: 3, group: "frontend" },
  { term: "jQuery", weight: 2, group: "frontend" },
  { term: "Tailwind CSS", aliases: ["tailwind"], weight: 2, group: "frontend" },
  { term: "Bootstrap", weight: 2, group: "frontend" },
  { term: "Redux", weight: 2, group: "frontend" },
  { term: "Vite", weight: 2, group: "frontend" },
  { term: "Webpack", weight: 2, group: "frontend" },
  { term: "responsive design", aliases: ["responsive web design"], weight: 2, group: "frontend" },
  { term: "accessibility", aliases: ["wcag", "a11y"], weight: 2, group: "frontend" },
  { term: "React Native", weight: 3, group: "frontend" },
  { term: "Flutter", weight: 3, group: "frontend" },

  // ------------------------------------------------------------------ backend
  { term: "Node.js", aliases: ["node", "nodejs"], weight: 3, group: "backend" },
  { term: "Express", aliases: ["express.js", "expressjs"], weight: 2, group: "backend" },
  { term: "Django", weight: 3, group: "backend" },
  { term: "Flask", weight: 3, group: "backend" },
  { term: "FastAPI", weight: 3, group: "backend" },
  { term: "Spring", aliases: ["spring boot"], weight: 3, group: "backend" },
  { term: ".NET", aliases: ["dotnet", "asp.net", ".net core"], weight: 3, group: "backend" },
  { term: "Laravel", weight: 3, group: "backend" },
  { term: "REST API", aliases: ["rest", "restful", "restful api", "rest apis"], weight: 3, group: "backend" },
  { term: "GraphQL", weight: 3, group: "backend" },
  { term: "gRPC", weight: 2, group: "backend" },
  { term: "microservices", weight: 2, group: "backend" },
  { term: "API integration", aliases: ["api integrations", "third party api"], weight: 2, group: "backend" },
  { term: "MERN stack", aliases: ["mern"], weight: 2, group: "backend" },
  { term: "full stack", aliases: ["fullstack", "full stack development"], weight: 2, group: "backend" },
  { term: "message queue", aliases: ["rabbitmq", "kafka", "sqs"], weight: 2, group: "backend" },

  // ----------------------------------------------------------------- database
  { term: "MySQL", weight: 3, group: "database" },
  { term: "PostgreSQL", aliases: ["postgres"], weight: 3, group: "database" },
  { term: "MS SQL Server", aliases: ["sql server", "mssql", "t sql", "tsql"], weight: 3, group: "database" },
  { term: "Oracle", aliases: ["pl/sql", "plsql"], weight: 3, group: "database" },
  { term: "MongoDB", aliases: ["mongo"], weight: 3, group: "database" },
  { term: "Redis", weight: 2, group: "database" },
  { term: "Firebase", weight: 2, group: "database" },
  { term: "NoSQL", weight: 2, group: "database" },
  { term: "SQLite", weight: 2, group: "database" },
  { term: "Elasticsearch", aliases: ["elastic search"], weight: 2, group: "database" },
  { term: "data modelling", aliases: ["data modeling", "er modelling", "er modeling"], weight: 2, group: "database" },

  // -------------------------------------------------------------------- cloud
  { term: "AWS", aliases: ["amazon web services"], weight: 3, group: "cloud" },
  { term: "Microsoft Azure", aliases: ["azure"], weight: 3, group: "cloud" },
  { term: "Google Cloud", aliases: ["gcp", "google cloud platform"], weight: 3, group: "cloud" },
  { term: "Heroku", weight: 2, group: "cloud" },
  { term: "Vercel", weight: 2, group: "cloud" },
  { term: "serverless", aliases: ["lambda", "azure functions"], weight: 2, group: "cloud" },
  { term: "cloud migration", weight: 2, group: "cloud" },
  { term: "SaaS", weight: 2, group: "cloud" },

  // ------------------------------------------------------------------- devops
  { term: "Git", weight: 3, group: "devops" },
  { term: "GitHub", weight: 2, group: "devops" },
  { term: "GitLab", weight: 2, group: "devops" },
  { term: "CI/CD", aliases: ["ci cd", "continuous integration", "continuous delivery", "continuous deployment"], weight: 3, group: "devops" },
  { term: "GitHub Actions", weight: 2, group: "devops" },
  { term: "Jenkins", weight: 3, group: "devops" },
  { term: "Docker", aliases: ["containers", "containerisation", "containerization"], weight: 3, group: "devops" },
  { term: "Kubernetes", aliases: ["k8s"], weight: 3, group: "devops" },
  { term: "Terraform", aliases: ["infrastructure as code", "iac"], weight: 3, group: "devops" },
  { term: "Ansible", weight: 3, group: "devops" },
  { term: "Linux", aliases: ["unix", "ubuntu", "red hat", "rhel", "centos"], weight: 3, group: "devops" },
  { term: "Bash", aliases: ["shell scripting", "shell script"], weight: 3, group: "devops" },
  { term: "PowerShell", weight: 3, group: "devops" },
  { term: "Batch scripting", aliases: ["batch script", "batch files"], weight: 2, group: "devops" },
  { term: "monitoring", aliases: ["observability", "grafana", "prometheus"], weight: 2, group: "devops" },
  { term: "version control", weight: 2, group: "devops" },

  // ----------------------------------------------------------------- security
  { term: "penetration testing", aliases: ["pen testing", "pentesting", "pen test", "ethical hacking"], weight: 3, group: "security" },
  { term: "vulnerability assessment", aliases: ["vulnerability scanning", "vulnerability management"], weight: 3, group: "security" },
  { term: "incident response", weight: 3, group: "security" },
  { term: "SIEM", aliases: ["splunk", "microsoft sentinel", "qradar"], weight: 3, group: "security" },
  { term: "SOC", aliases: ["security operations centre", "security operations center"], weight: 3, group: "security" },
  { term: "threat intelligence", aliases: ["threat hunting"], weight: 3, group: "security" },
  { term: "malware analysis", weight: 3, group: "security" },
  { term: "digital forensics", aliases: ["forensics"], weight: 3, group: "security" },
  { term: "OWASP", aliases: ["owasp top 10"], weight: 3, group: "security" },
  { term: "Burp Suite", aliases: ["burp"], weight: 3, group: "security" },
  { term: "Nmap", weight: 3, group: "security" },
  { term: "Wireshark", weight: 3, group: "security" },
  { term: "Metasploit", weight: 3, group: "security" },
  { term: "Nessus", weight: 3, group: "security" },
  { term: "Kali Linux", aliases: ["kali"], weight: 2, group: "security" },
  { term: "cryptography", aliases: ["encryption", "pki"], weight: 2, group: "security" },
  { term: "network security", weight: 2, group: "security" },
  { term: "application security", aliases: ["appsec", "secure coding", "secure by design"], weight: 3, group: "security" },
  { term: "DevSecOps", weight: 3, group: "security" },
  { term: "IAM", aliases: ["identity and access management", "access management"], weight: 3, group: "security" },
  { term: "SSO", aliases: ["single sign on", "oauth", "oauth2", "oidc", "saml", "keycloak"], weight: 3, group: "security" },
  { term: "MFA", aliases: ["multi factor authentication", "two factor authentication", "2fa"], weight: 2, group: "security" },
  { term: "endpoint security", aliases: ["edr", "antivirus", "endpoint protection"], weight: 3, group: "security" },
  { term: "phishing", aliases: ["phishing awareness", "social engineering"], weight: 2, group: "security" },
  { term: "risk assessment", aliases: ["risk management"], weight: 2, group: "security" },
  { term: "GDPR", aliases: ["data protection"], weight: 2, group: "security" },
  { term: "ISO 27001", aliases: ["iso27001"], weight: 2, group: "security" },
  { term: "Cyber Essentials", weight: 2, group: "security" },

  // --------------------------------------------------------------------- data
  { term: "machine learning", aliases: ["ml"], weight: 3, group: "data" },
  { term: "deep learning", aliases: ["neural networks", "neural network"], weight: 3, group: "data" },
  { term: "TensorFlow", weight: 3, group: "data" },
  { term: "PyTorch", weight: 3, group: "data" },
  { term: "scikit-learn", aliases: ["sklearn", "scikit learn"], weight: 3, group: "data" },
  { term: "Keras", weight: 2, group: "data" },
  { term: "pandas", weight: 3, group: "data" },
  { term: "NumPy", weight: 2, group: "data" },
  { term: "NLP", aliases: ["natural language processing"], weight: 3, group: "data" },
  { term: "computer vision", aliases: ["opencv", "yolo"], weight: 3, group: "data" },
  { term: "LLM", aliases: ["large language model", "generative ai", "genai"], weight: 3, group: "data" },
  { term: "data analysis", aliases: ["data analytics", "analytics"], weight: 2, group: "data" },
  { term: "data pipeline", aliases: ["etl", "elt", "data engineering"], weight: 3, group: "data" },
  { term: "Power BI", aliases: ["powerbi"], weight: 3, group: "data" },
  { term: "Tableau", weight: 3, group: "data" },
  { term: "data visualisation", aliases: ["data visualization"], weight: 2, group: "data" },
  { term: "statistics", aliases: ["statistical analysis"], weight: 2, group: "data" },
  { term: "OCR", aliases: ["optical character recognition", "document processing"], weight: 2, group: "data" },
  { term: "RPA", aliases: ["robotic process automation", "uipath", "blue prism", "electroneek"], weight: 3, group: "data" },

  // --------------------------------------------------------- IT support / M365
  { term: "Windows 10/11", aliases: ["windows 10", "windows 11", "windows desktop"], weight: 3, group: "itsupport" },
  { term: "Windows Server", weight: 3, group: "itsupport" },
  { term: "Microsoft 365", aliases: ["m365", "office 365", "o365", "microsoft office"], weight: 3, group: "itsupport" },
  { term: "Outlook", weight: 2, group: "itsupport" },
  { term: "Microsoft Teams", aliases: ["teams"], weight: 2, group: "itsupport" },
  { term: "SharePoint", weight: 3, group: "itsupport" },
  { term: "OneDrive", weight: 2, group: "itsupport" },
  { term: "Excel", weight: 2, group: "itsupport" },
  { term: "Active Directory", aliases: ["ad", "azure ad", "entra id", "microsoft entra", "entra"], weight: 3, group: "itsupport" },
  { term: "Microsoft Intune", aliases: ["intune", "endpoint manager", "mdm", "mobile device management"], weight: 3, group: "itsupport" },
  { term: "Windows Autopilot", aliases: ["autopilot"], weight: 3, group: "itsupport" },
  { term: "Group Policy", aliases: ["gpo"], weight: 2, group: "itsupport" },
  { term: "Exchange", aliases: ["exchange online"], weight: 3, group: "itsupport" },
  { term: "imaging", aliases: ["os installation", "device build", "reimaging", "sccm"], weight: 2, group: "itsupport" },
  { term: "hardware troubleshooting", aliases: ["hardware support", "hardware faults", "hardware and software"], weight: 2, group: "itsupport" },
  { term: "printers", aliases: ["printer support", "peripherals"], weight: 2, group: "itsupport" },
  { term: "mobile device support", aliases: ["mobile devices", "smartphones"], weight: 2, group: "itsupport" },
  { term: "remote support", aliases: ["remote desktop", "remote assistance"], weight: 2, group: "itsupport" },
  { term: "asset management", aliases: ["asset lifecycle", "inventory"], weight: 2, group: "itsupport" },
  { term: "software installation", aliases: ["software deployment", "application support"], weight: 2, group: "itsupport" },
  { term: "password reset", aliases: ["password resets", "account administration", "user accounts"], weight: 2, group: "itsupport" },
  { term: "onboarding", aliases: ["new starter", "starters and leavers", "offboarding"], weight: 2, group: "itsupport" },
  { term: "meeting room technology", aliases: ["av support", "audio visual", "collaboration tools"], weight: 2, group: "itsupport" },

  // ------------------------------------------------------------------ network
  { term: "TCP/IP", aliases: ["tcp ip"], weight: 3, group: "network" },
  { term: "DNS", weight: 3, group: "network" },
  { term: "DHCP", weight: 3, group: "network" },
  { term: "VPN", weight: 3, group: "network" },
  { term: "Wi-Fi", aliases: ["wifi", "wireless"], weight: 2, group: "network" },
  { term: "LAN/WAN", aliases: ["lan", "wan"], weight: 2, group: "network" },
  { term: "firewall", aliases: ["firewalls"], weight: 3, group: "network" },
  { term: "network troubleshooting", aliases: ["connectivity diagnostics", "network diagnostics", "network connectivity"], weight: 3, group: "network" },
  { term: "switches and routers", aliases: ["routers", "switches", "cisco"], weight: 2, group: "network" },

  // --------------------------------------------------------- service management
  { term: "ITSM", aliases: ["it service management", "service management"], weight: 3, group: "service" },
  { term: "ServiceNow", weight: 3, group: "service" },
  { term: "Jira", weight: 2, group: "service" },
  { term: "Halo ITSM", aliases: ["halo", "haloitsm"], weight: 3, group: "service" },
  { term: "Freshservice", aliases: ["freshdesk"], weight: 2, group: "service" },
  { term: "Zendesk", weight: 2, group: "service" },
  { term: "ITIL", aliases: ["itil foundation"], weight: 3, group: "service" },
  { term: "incident management", aliases: ["incident triage", "incidents"], weight: 3, group: "service" },
  { term: "service request fulfilment", aliases: ["service requests", "request fulfilment", "request fulfillment"], weight: 2, group: "service" },
  { term: "change management", weight: 2, group: "service" },
  { term: "problem management", weight: 2, group: "service" },
  { term: "SLA", aliases: ["service level", "service levels", "service level agreement"], weight: 3, group: "service" },
  { term: "escalation", aliases: ["escalate", "escalating"], weight: 2, group: "service" },
  { term: "knowledge base", aliases: ["knowledge article", "knowledge articles", "knowledge management"], weight: 2, group: "service" },
  { term: "ticketing system", aliases: ["ticketing", "tickets", "ticket lifecycle"], weight: 3, group: "service" },
  { term: "first line support", aliases: ["1st line", "first line", "1st line support", "service desk", "help desk", "helpdesk"], weight: 3, group: "service" },
  { term: "second line support", aliases: ["2nd line", "second line", "2nd line support", "1.5 line"], weight: 3, group: "service" },
  { term: "desktop support", aliases: ["deskside support", "end user support", "end user computing"], weight: 3, group: "service" },
  { term: "customer service", aliases: ["customer focused", "customer satisfaction", "user experience"], weight: 2, group: "service" },
  { term: "continuous improvement", aliases: ["service improvement", "process improvement"], weight: 2, group: "service" },

  // ------------------------------------------------------------------- method
  { term: "Agile", aliases: ["agile methodology"], weight: 2, group: "method" },
  { term: "Scrum", weight: 2, group: "method" },
  { term: "Kanban", weight: 2, group: "method" },
  { term: "code review", aliases: ["peer review", "pull request"], weight: 2, group: "method" },
  { term: "unit testing", aliases: ["automated testing", "test driven development", "tdd", "jest", "vitest", "integration testing"], weight: 3, group: "method" },
  { term: "OOP", aliases: ["object oriented", "object oriented programming"], weight: 2, group: "method" },
  { term: "SOLID", weight: 1, group: "method" },
  { term: "SDLC", aliases: ["software development lifecycle"], weight: 2, group: "method" },
  { term: "documentation", aliases: ["technical documentation", "documenting", "standard operating procedures"], weight: 2, group: "method" },
  { term: "troubleshooting", aliases: ["troubleshoot", "fault finding", "diagnostics"], weight: 3, group: "method" },
  { term: "automation", aliases: ["automate", "scripting"], weight: 3, group: "method" },

  // --------------------------------------------------------------------- soft
  { term: "communication", aliases: ["communication skills", "written and verbal"], weight: 1, group: "soft" },
  { term: "problem solving", aliases: ["problem-solving", "analytical skills", "analytical"], weight: 1, group: "soft" },
  { term: "teamwork", aliases: ["team player", "collaboration", "collaborative"], weight: 1, group: "soft" },
  { term: "ownership", aliases: ["take ownership", "accountability"], weight: 1, group: "soft" },
  { term: "attention to detail", weight: 1, group: "soft" },
  { term: "time management", aliases: ["prioritise", "prioritisation", "multiple priorities", "managing priorities"], weight: 1, group: "soft" },
  { term: "adaptability", aliases: ["flexible", "adaptable"], weight: 1, group: "soft" },
  { term: "stakeholder management", aliases: ["stakeholders"], weight: 1, group: "soft" },
  { term: "mentoring", aliases: ["coaching", "knowledge sharing"], weight: 1, group: "soft" },
  { term: "proactive", aliases: ["self motivated", "use own initiative", "initiative"], weight: 1, group: "soft" },
  { term: "work independently", aliases: ["independently", "autonomously"], weight: 1, group: "soft" },

  // ------------------------------------------------------------ qualification
  { term: "degree", aliases: ["bsc", "ba", "bachelors", "bachelor's", "undergraduate degree"], weight: 2, group: "qualification" },
  { term: "MSc", aliases: ["masters", "master's", "postgraduate"], weight: 2, group: "qualification" },
  { term: "HND", aliases: ["hnc"], weight: 1, group: "qualification" },
  { term: "CompTIA", aliases: ["a+", "network+", "security+"], weight: 3, group: "qualification" },
  { term: "Microsoft certification", aliases: ["microsoft fundamentals", "az-900", "ms-900", "microsoft certified"], weight: 3, group: "qualification" },
  { term: "CCNA", aliases: ["cisco certified"], weight: 3, group: "qualification" },
  { term: "CISSP", weight: 3, group: "qualification" },
  { term: "CEH", aliases: ["certified ethical hacker"], weight: 3, group: "qualification" },
  { term: "OSCP", weight: 3, group: "qualification" },
];

/** Terms an advert uses that are noise, never a requirement. */
export const STOP_PHRASES = new Set([
  "the successful candidate",
  "our people",
  "equal opportunity",
  "reasonable adjustments",
  "please note",
  "click apply",
  "job description",
  "we are looking",
  "you will be",
]);
