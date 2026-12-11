import { childAgeAtVisitInMonths } from "./child-age";

type BirthMonth = { birthYear: number; birthMonth: number };

export function weekendChildAge(child: BirthMonth, date: string): number | null {
  const months = childAgeAtVisitInMonths(date, child.birthYear, child.birthMonth);
  return months === null ? null : Math.floor(months / 12);
}

type Check = (value: number) => boolean;
type AgeRule = { age?: Check; grade?: Check };

// Match whole labels. Free text with extra restrictions (height, accompaniment,
// lotteries, individual activities, etc.) stays a condition to verify officially.
function parseAgeLabel(label: string | null): AgeRule | null {
  const text = label?.normalize("NFKC").trim().replace(/\s+/g, "").replace(/[〜~–―−]/g, "-");
  if (!text) return null;
  if (/^(どなたでも|誰でも|全年齢|年齢制限なし|(?:子ども|こども|子供)から大人まで)$/u.test(text)) return {};

  // This exact form confirms both cohorts with an explicit accompaniment rule.
  if (/^未就学児(?:-|から)大人(?:まで)?(?:\(未就学児は保護者同伴\))?$/u.test(text)) return { age: () => true };

  // A published minimum for the participant still applies when younger children
  // may watch or there is a stated accompaniment requirement.
  const participantOnly = /^(小学\d年生以上)(?:\(\d年生未満は保護者同伴でも不可\))$/u.exec(text)?.[1] ??
    /^(小学生以上)[。.]未就学児は保護者が体験し見学可(?:\([^)]*\))?[。.]?$/u.exec(text)?.[1];
  if (participantOnly) return parseAgeLabel(participantOnly);

  const primaryGrade = /^小学([1-6])年生以上$/u.exec(text);
  if (primaryGrade) return { grade: (grade) => grade >= Number(primaryGrade[1]) };

  const school = /^(未就学児|小学生|小学生以上|小学生以下)$/u.exec(text)?.[1];
  if (school === "未就学児") return { grade: (grade) => grade < 1 };
  if (school === "小学生") return { grade: (grade) => grade >= 1 && grade <= 6 };
  if (school === "小学生以上") return { grade: (grade) => grade >= 1 };
  if (school === "小学生以下") return { grade: (grade) => grade <= 6 };

  const bound = /^(\d{1,2})歳(以上|から|以下|未満|まで)?$/u.exec(text);
  if (bound) {
    const limit = Number(bound[1]);
    switch (bound[2]) {
      case "以上":
      case "から": return { age: (age) => age >= limit };
      case "未満": return { age: (age) => age < limit };
      case "以下":
      case "まで": return { age: (age) => age <= limit };
      default: return { age: (age) => age === limit };
    }
  }
  const range = /^(\d{1,2})歳?-(\d{1,2})歳$/u.exec(text);
  if (range && Number(range[1]) <= Number(range[2])) {
    return { age: (age) => age >= Number(range[1]) && age <= Number(range[2]) };
  }
  const throughPrimary = /^(\d{1,2})歳-小学生$/u.exec(text);
  if (throughPrimary) return { age: (age) => age >= Number(throughPrimary[1]), grade: (grade) => grade <= 6 };
  const throughMiddle = /^(\d{1,2})歳-中学生$/u.exec(text);
  if (throughMiddle) return { age: (age) => age >= Number(throughMiddle[1]), grade: (grade) => grade <= 9 };
  return null;
}

function checkAgeRule(rule: AgeRule, child: BirthMonth, date: string): boolean | null {
  const age = weekendChildAge(child, date);
  const [year, month, day] = date.split("-").map(Number);
  if (rule.age) {
    if (age === null) return null;
    // The stored birth month is enough for display. On a birthday month,
    // an age restriction can require the actual day, which we do not store.
    const fits = rule.age(age);
    const isLastOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate() === day;
    if (month === child.birthMonth && age > 0 && !isLastOfMonth && rule.age(age - 1) !== fits) return null;
    if (!fits) return false;
  }
  if (!rule.grade) return true;
  if (age === null) return null;

  // Japanese school cohorts run from April 2 to the following April 1.
  // April birth dates straddling a school-stage boundary cannot be resolved from month alone.
  const schoolYear = year - Number(month < 4);
  const grade = schoolYear - child.birthYear + Number(child.birthMonth < 4) - 6;
  const fits = rule.grade(grade);
  return child.birthMonth === 4 && rule.grade(grade + 1) !== fits ? null : fits;
}

export function participationForChild(label: string | null, child: BirthMonth, date: string): boolean | null {
  const rule = parseAgeLabel(label);
  return rule ? checkAgeRule(rule, child, date) : null;
}

export function eventParticipationForChild(label: string | null, child: BirthMonth, date: string): boolean | null {
  const verified = participationForChild(label, child, date);
  if (verified !== null) return verified;

  // A leading minimum can rule out a child even when the full label has other
  // conditions. It cannot establish eligibility on its own.
  const text = label?.normalize("NFKC").trim() ?? "";
  if (/または|も参加|でも参加|場合は要問合せ/u.test(text)) return null;
  const minimum = /^(小学生以上|小学[1-6]年生以上|\d{1,2}歳(?:以上|から))(?=$|[、。・(※\s]|で[、。])/u.exec(text)?.[1] ??
    /^(\d{1,2})歳[〜~–-](?:大人|成人|\d{1,2}歳)/u.exec(text)?.[1];
  if (!minimum) return null;
  const minimumOnly = /^\d+$/u.test(minimum) ? minimum + "歳以上" : minimum;
  return participationForChild(minimumOnly, child, date) === false ? false : null;
}
