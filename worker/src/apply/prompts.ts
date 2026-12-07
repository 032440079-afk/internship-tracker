/*
 * Başvuru asistanının yapay zekâ talimatları ve şemaları. Kural: model yalnızca CV'de ve kullanıcının verdiği
 * bilgilerde yazanı kullanır; deneyim, sertifika ya da sayı UYDURMAZ (ön yazının değeri gerçek olmasında).
 */
import { z } from 'zod';
import type { Criteria } from './criteria.js';
import { STYLE_RULES } from './humanize.js';

const cefr = z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']).nullable();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();

export const JobFactsSchema = z.object({
  title: z.string(),
  company: z.string(),
  country: z.string().length(2).nullable().describe('ISO 3166-1 alpha-2, e.g. NL, DE, GB'),
  city: z.string().nullable(),
  isInternship: z.boolean().describe('true for internships, traineeships, placements, working-student-like intern roles'),
  startDate: date,
  endDate: date,
  durationMonths: z.number().nullable(),
  paid: z.boolean().nullable().describe('true if any salary/stipend is stated, false if explicitly unpaid, null if not stated'),
  salaryText: z.string().nullable(),
  englishLevel: cefr.describe('Required English level as CEFR; "fluent" = C1, "native" = C2, "good" = B2'),
  otherLanguages: z.array(z.string()).describe('Required non-English languages with level, e.g. "German (fluent)"; [] if none or only "a plus"'),
  languages: z.array(z.object({
    code: z.string().length(2).describe('ISO 639-1, e.g. en, de'),
    level: cefr.describe('CEFR; "fluent"/"business fluent" = C1, "native" = C2, "good"/"very good" = B2, "basic" = A2'),
    required: z.boolean().describe('false if the ad calls it "a plus", "nice to have" or "preferred"'),
  })).describe('Every language the ad mentions, including English; [] if none'),
  degreeLevels: z.array(z.enum(['bachelor', 'master', 'phd'])).describe('Which study levels may apply; [] if the ad does not restrict it'),
  studentStatus: z.enum(['enrolled', 'graduate', 'any']).nullable().describe('enrolled = must be a current student; graduate = only graduates; null if not stated'),
  fields: z.array(z.string()).describe('Fields of study the ad asks for, in English, e.g. "industrial engineering", "business administration"; [] if none'),
  excludedHost: z.boolean().describe('true only if the host is an EU institution or body, an organisation managing EU programmes, or an embassy/consulate'),
  digital: z.boolean().describe('true if the work is mainly data analysis, software, automation, digital transformation or similar digital skills'),
  workPermitRequired: z.boolean().describe('true if the ad says candidates must already have the right to work or that no visa sponsorship is offered'),
  localEnrollmentRequired: z.boolean().describe('true if candidates must be enrolled at a university in that country'),
  applicationDeadline: date,
  contactEmail: z.string().nullable().describe('A recruiter or contact email written in the ad, else null'),
});

export const PARSE_SYSTEM = `You extract facts from an internship ad for a student's tracker.
Use only what the ad states; when something is not stated use null (or false / [] for booleans and lists).
Dates must be YYYY-MM-DD; if only a month is given (e.g. "July 2027") use the 1st of that month.
Requirements in "nice to have", "a plus" or "preferred" sections are not required.`;

/** CV PDF'inden çıkarılan bilgiler. text: CV'nin düz metni (ATS ve taslaklar bunu kullanır), gerisi özet. */
export const CvSchema = z.object({
  text: z.string().describe('The full CV as plain text, in its original language and order, with section headings; nothing left out, nothing added'),
  name: z.string().nullable(),
  education: z.array(z.object({
    school: z.string(), degree: z.string().nullable(), field: z.string().nullable(),
    start: z.string().nullable(), end: z.string().nullable().describe('"present" if ongoing'), gpa: z.string().nullable(),
  })),
  experience: z.array(z.object({
    title: z.string(), organisation: z.string(), start: z.string().nullable(), end: z.string().nullable(),
    summary: z.string().describe('One sentence in Turkish'),
  })),
  skills: z.array(z.string()).max(30).describe('Skills and methods, e.g. "Lean", "production planning"'),
  tools: z.array(z.string()).max(30).describe('Software and tools, e.g. "Excel", "SAP", "Python"'),
  languages: z.array(z.object({
    code: z.string().length(2).describe('ISO 639-1'),
    // Eskiden ana dil C2 yazılırdı; ana dil ayrı bir seviye
    level: z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'native']).nullable().describe('CEFR, or "native" for a native language / mother tongue; "fluent"/"advanced" = C1; "intermediate" = B1; null if not stated'),
  })),
  projects: z.array(z.string()).max(10).describe('Project titles with one short detail each'),
  // Profil formunu otomatik doldurmak için (kullanıcı sonra düzeltebilir)
  department: z.string().nullable().describe('Current field of study as written, e.g. "Industrial Engineering"'),
  degreeLevel: z.enum(['bachelor', 'master', 'phd']).nullable().describe('Level of the current (ongoing or latest) degree'),
  fields: z.array(z.string()).max(6).describe('Study fields in English, lowercase, for matching job requirements, e.g. "industrial engineering", "logistics"'),
  citizenship: z.string().length(2).nullable().describe('ISO 3166-1 alpha-2, only if nationality is stated'),
  contact: z.object({ email: z.string().nullable(), phone: z.string().nullable(), linkedin: z.string().nullable() }),
});

// Transkript: not ortalaması ve dersler, ön yazıda somut kanıt ("Operations Research: AA") ve ATS için
export const TranscriptSchema = z.object({
  school: z.string().nullable(), faculty: z.string().nullable(), department: z.string().nullable(),
  degreeLevel: z.enum(['bachelor', 'master', 'phd']).nullable(),
  studentNo: z.string().nullable(),
  gpa: z.string().nullable().describe('Cumulative GPA exactly as written, e.g. "3.21"'),
  gpaScale: z.number().nullable().describe('Usually 4 or 100'),
  creditsCompleted: z.number().nullable().describe('Total ECTS (or local credits) completed'),
  classYear: z.number().int().min(1).max(8).nullable(),
  courses: z.array(z.object({
    code: z.string().nullable(), name: z.string().describe('As written'), nameEn: z.string().describe('English course name'),
    grade: z.string().nullable().describe('Letter or number as written'), credits: z.number().nullable(), term: z.string().nullable(),
  })).max(100).describe('Passed and ongoing courses; skip withdrawn ones'),
  highlights: z.array(z.string()).max(8).describe('English names of the best-graded courses that matter for internships'),
});

// Öğrenci belgesi: kayıtlı öğrenci olduğunun kanıtı (Erasmus+ stajı için şart), sınıf ve bölüm
export const StudentCertSchema = z.object({
  name: z.string().nullable(), school: z.string().nullable(), faculty: z.string().nullable(), department: z.string().nullable(),
  degreeLevel: z.enum(['bachelor', 'master', 'phd']).nullable(),
  studentNo: z.string().nullable(), classYear: z.number().int().min(1).max(8).nullable(), entryYear: z.number().int().nullable(),
  enrolled: z.boolean().nullable().describe('true if the document states the person is an active student'),
  issueDate: z.string().nullable().describe('YYYY-MM-DD'), term: z.string().nullable().describe('Academic year/term stated'),
});

const NO_ID = 'Never output national ID numbers (T.C. kimlik no), birth dates, addresses, parents\' names or barcode/verification codes.';
export const TRANSCRIPT_SYSTEM = `You read a university transcript (PDF, often Turkish) for an internship application assistant.
Extract only what the document states; never guess. Translate course names to English in "nameEn". ${NO_ID}`;
export const STUDENT_CERT_SYSTEM = `You read a student certificate (öğrenci belgesi, PDF) for an internship application assistant.
Extract only what the document states; never guess. ${NO_ID}`;

export const CV_SYSTEM = `You read a student's CV (PDF) for an internship application assistant.
Copy the CV text faithfully into "text". Extract the other fields only from what the CV states: never guess, never add.
Dates as written in the CV (e.g. "09/2022", "2024"). Experience summaries in Turkish.
${NO_ID.replace('national ID numbers (T.C. kimlik no), ', 'national ID numbers, ')}`;

export const AtsSchema = z.object({
  requirements: z.array(z.object({
    text: z.string().describe('One requirement from the ad, short, translated into Turkish whatever the ad language; keep tool and product names (SAP, Excel, Python) as they are'),
    kind: z.enum(['must', 'nice']).describe('must = what the ad requires ("we expect", "you have", "Anforderungen", "profil recherché"); nice = what it calls a plus / preferred / advantage ("von Vorteil", "un plus", "nice to have")'),
    status: z.enum(['met', 'partial', 'missing']).describe('met only with clear evidence in the CV'),
    evidence: z.string().nullable().describe('Short quote or fact from the CV that shows it; null if missing'),
  })).max(15).describe('The ad requirements (skills, tools, experience, education, languages), most important first'),
  score: z.number().int().min(0).max(100).describe('How well the CV matches the requirements, 0-100'),
  strengths: z.array(z.string()).max(6),
  gaps: z.array(z.string()).max(6).describe('Requirements the CV does not show'),
  missingKeywords: z.array(z.string()).max(12).describe('Important ad keywords absent from the CV'),
  summary: z.string().describe('One or two sentences in Turkish'),
});

export const ATS_SYSTEM = `You are an ATS-style reviewer. Compare the candidate's CV (given first) with the internship ad.
Be strict and honest: score only on evidence in the CV. List the ad's requirements one by one and mark each as
met (clear evidence), partial (related but weaker evidence) or missing. Do not count a skill as met because it is
"likely". Write requirement texts, strengths, gaps and the summary in Turkish even when the ad is in German, French or another
language (translate, do not copy the original sentence); only missingKeywords stay in the ad's language.`;

export const DraftSchema = z.object({
  subject: z.string().max(140),
  body: z.string().describe('The email body, plain text, ready to send'),
  coverLetter: z.string().describe('A one-page cover letter, plain text; empty string for a research lab'),
});

export interface DraftContext {
  hostType: 'company' | 'lab';
  criteria: Criteria;
  facts: string;
  signature: string;
  /** Okulun başvuru son tarihi (YYYY-AA-GG); boşsa e-postada geçmez */
  deadline?: string;
}

// Eskiden kurucuya özel yazılmıştı ("He…", sabit 5 Ocak 2027 son tarihi); artık cinsiyetsiz ve kişinin profilinden
export function draftSystem(c: DraftContext): string {
  return `You write internship application emails for a student. Write in English, natural and specific, no clichés,
no exaggeration. NEVER invent experience, numbers, skills, courses or certificates: use only what is in the CV and in
"About me". If something useful is missing, leave it out. Do not assume the student's gender: write in the first
person ("I") and never use he/she for the student.

Fixed facts to include:
- I would join as an Erasmus+ trainee from ${fmt(c.criteria.availableFrom)} to ${fmt(c.criteria.availableTo)}.
- Under Erasmus+ the host needs no work-permit application or visa sponsorship; the host only signs a short
  acceptance letter and the Erasmus+ Learning Agreement, which I prepare.
${c.deadline ? `- My university's application deadline is ${fmt(c.deadline)}, so an early reply helps.\n` : ''}${c.hostType === 'lab'
    ? '- This is a research lab: no salary is expected (I am funded by my Erasmus+ grant). Ask whether the group could host me and mention one specific link to their work only if it is given in the ad text. coverLetter must be "".'
    : '- This is a company: an internship stipend is welcome but not a condition. Mention the specific role. Write a one-page coverLetter as well (no address block, start with "Dear ...").'}

Email: subject line under 90 characters that names Erasmus+ traineeship and the dates; body under 220 words;
end with this signature exactly:
${c.signature}

${STYLE_RULES}

About me (from the student):
${c.facts || '(none)'}`;
}

function fmt(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/**
 * Ev sahibinin yalnızca antetli kağıdına koyup imzalayacağı kabul mektubu taslağı (BUÜ'nün istediği alanlar:
 * tarihler gün/ay/yıl, imza, mühür, imzalayanın unvanı). Yapay zekâsız: alanlar sabit ve doğru olmalı.
 */
export function acceptanceLetter(o: { studentName: string; university: string; department: string; host: string; role: string; criteria: Criteria }): string {
  const d = (iso: string) => iso.split('-').reverse().join('/');
  return `[On the host organisation's letterhead]

Date: ____/____/______

LETTER OF ACCEPTANCE — ERASMUS+ TRAINEESHIP

To: ${o.university}, Erasmus Office

We hereby confirm that ${o.host} accepts ${o.studentName}, ${o.department} student at ${o.university},
as an Erasmus+ trainee (${o.role || 'Intern'}).

Start date: ${d(o.criteria.availableFrom)}
End date:   ${d(o.criteria.availableTo)}
Working language: English

Name and title of signatory: ______________________
Signature and stamp: ______________________`;
}
