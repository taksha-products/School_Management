/**
 * Choices for the staff form's Job title and Department dropdowns. They are suggestions:
 * the form also offers "Other" for anything not listed, and the backend stores free text.
 */
export interface OptionGroup {
  label: string;
  options: string[];
}

export const JOB_TITLE_GROUPS: OptionGroup[] = [
  {
    label: "Teaching",
    options: [
      "Principal",
      "Vice principal",
      "Head of department",
      "Class teacher",
      "Subject teacher",
      "Pre-primary teacher",
      "Physical education teacher",
      "Special educator",
      "Counsellor",
      "Librarian",
      "Lab assistant"
    ]
  },
  {
    label: "Office and accounts",
    options: [
      "Accountant",
      "Accounts assistant",
      "Office administrator",
      "Office assistant",
      "Receptionist",
      "Admissions officer",
      "IT administrator"
    ]
  },
  {
    label: "Transport and support",
    options: ["Transport in-charge", "Transport coordinator", "Nurse", "Security supervisor", "Support staff"]
  }
];

export const DEPARTMENT_GROUPS: OptionGroup[] = [
  {
    label: "Classes",
    options: ["Pre-primary", "Primary", "Middle school", "High school", "Higher secondary"]
  },
  {
    label: "Subjects",
    options: [
      "Mathematics",
      "Science",
      "Languages",
      "Social studies",
      "Computer science",
      "Physical education",
      "Arts and music"
    ]
  },
  {
    label: "Non-teaching",
    options: ["Administration", "Accounts", "Admissions", "Library", "Transport", "Support services"]
  }
];

/** Suggestions for the subject a subject teacher takes; any other subject can be typed. */
export const SUBJECT_SUGGESTIONS = [
  "English",
  "Hindi",
  "Kannada",
  "Mathematics",
  "Science",
  "Physics",
  "Chemistry",
  "Biology",
  "Social studies",
  "EVS",
  "Computer science",
  "Physical education",
  "Arts",
  "Music"
];
