// Education vocabularies for the education sector profile (stage 4, 2026-11-29).
//
// SCHOOL_PRACTICE: the everyday words of a school board or college, written for Dashi as an
// example (not a standard), so plain-language prompts land on a concept.
// CASE_BADGES: the core terms of two open 1EdTech standards, CASE (Competencies and Academic
// Standards Exchange: learning outcomes and how they relate) and Open Badges 3.0 (verifiable
// credentials for what someone learned). A slice: labels and short definitions written for
// Dashi; the full specifications are at the sources.
// `same` names the matching concept in another pack ('pack id:label'): the bench draws that crosswalk.
const c = (id, label, broader, alt, same, def) => ({ id, label, ...(broader ? { broader: [broader] } : {}), ...(alt ? { alt } : {}), ...(same ? { same } : {}), ...(def ? { def } : {}) });

export const SCHOOL_PRACTICE = {
  id: 'school-practice', name: 'School board or college: practice words (Example)', short: 'School words', sector: 'education', example: true,
  licence: 'Example, written for Dashi', source: '',
  note: 'An example vocabulary for a school board or a small college: learners, people, records, teaching and duties. Not a standard; pair it with CASE and Open Badges.',
  concepts: [
    c('learners', 'Learners'), c('people', 'People in a school'), c('records', 'Records'), c('teaching', 'Teaching and learning'), c('duties', 'Duties'),
    c('student', 'Student', 'learners', ['student', 'students', 'pupil', 'pupils', 'learner', 'learners']),
    c('minor', 'Minor', 'learners', ['minor', 'minors', 'under 18', 'child', 'children', 'youth']),
    c('adult-learner', 'Adult learner', 'learners', ['adult learner', 'mature student', 'continuing education']),
    c('parent', 'Parent or guardian', 'people', ['parent', 'parents', 'guardian', 'caregiver', 'family']),
    c('teacher', 'Teacher', 'people', ['teacher', 'teachers', 'instructor', 'faculty', 'educator']),
    c('support-staff', 'Support staff', 'people', ['educational assistant', 'resource teacher', 'guidance counsellor', 'school psychologist', 'learning support']),
    c('student-record', 'Student record', 'records', ['student record', 'student file', 'cumulative file', 'student number', 'student id']),
    c('grades', 'Grades and marks', 'records', ['grade', 'grades', 'mark', 'marks', 'report card', 'transcript', 'gpa'], ['case-badges:Result']),
    c('iep', 'Individual program plan', 'records', ['iep', 'ipp', 'individual program plan', 'individual education plan', 'adaptations', 'accommodations']),
    c('discipline', 'Discipline and safety', 'records', ['suspension', 'suspended', 'expelled', 'incident report', 'behaviour plan', 'safety plan']),
    c('attendance', 'Attendance', 'records', ['attendance', 'absent', 'absences', 'truancy']),
    c('outcome', 'Learning outcome', 'teaching', ['learning outcome', 'outcomes', 'curriculum outcome', 'competency', 'standard'], ['case-badges:Competency framework item']),
    c('assessment', 'Assessment', 'teaching', ['assessment', 'test', 'exam', 'quiz', 'rubric', 'assignment'], ['case-badges:Rubric']),
    c('lesson', 'Lesson and unit', 'teaching', ['lesson plan', 'unit plan', 'lesson', 'unit', 'course outline', 'syllabus']),
    c('credential', 'Credential', 'teaching', ['badge', 'micro-credential', 'microcredential', 'certificate', 'credential'], ['case-badges:Achievement']),
    c('integrity', 'Academic integrity', 'duties', ['academic integrity', 'plagiarism', 'plagiarised', 'cheating', 'cheated', 'ai detector']),
    c('privacy', 'Privacy of student information', 'duties', ['student privacy', 'foippa', 'personal information', 'consent form']),
    c('wellbeing', 'Wellbeing and safeguarding', 'duties', ['wellbeing', 'mental health', 'child protection', 'safeguarding', 'duty to report']),
    c('inclusion', 'Inclusion', 'duties', ['inclusive education', 'inclusion', 'accessibility', 'universal design for learning', 'udl']),
  ],
};

export const CASE_BADGES = {
  id: 'case-badges', name: '1EdTech CASE and Open Badges 3.0: core terms (slice)', short: 'CASE + Open Badges', sector: 'education',
  licence: '1EdTech open specifications; this slice written for Dashi', source: 'https://www.1edtech.org/standards/case',
  note: 'How learning outcomes are written down and linked (CASE), and how what someone learned is shown as a verifiable badge (Open Badges 3.0). A slice of the terms; see the 1EdTech specifications for the full models.',
  concepts: [
    c('CASE', 'CASE: competencies and standards'), c('OB', 'Open Badges 3.0'),
    c('CFDocument', 'Competency framework', 'CASE', ['competency framework', 'curriculum framework', 'standards framework'], null, 'A published set of learning outcomes or competencies, such as a provincial curriculum.'),
    c('CFItem', 'Competency framework item', 'CASE', ['learning outcome', 'competency', 'standard', 'outcome statement'], null, 'One outcome, competency or standard inside a framework.'),
    c('CFAssociation', 'Association', 'CASE', ['is child of', 'precedes', 'exact match of', 'is related to'], null, 'How two items relate: one sits under another, comes before it, or matches it.'),
    c('CFRubric', 'Rubric', 'CASE', ['rubric', 'rubric criterion', 'performance level'], null, 'Criteria and levels for judging work against an outcome.'),
    c('CFSubject', 'Subject', 'CASE', ['subject', 'discipline', 'course area']),
    c('EducationLevel', 'Education level', 'CASE', ['grade level', 'grade 9', 'primary', 'secondary', 'post-secondary']),
    c('Achievement', 'Achievement', 'OB', ['achievement', 'badge', 'micro-credential', 'microcredential'], null, 'What a badge says someone did: its name, criteria and the outcomes it aligns to.'),
    c('AchievementCredential', 'Achievement credential', 'OB', ['open badge', 'verifiable credential', 'digital credential'], null, 'A signed, verifiable record that a person earned an achievement.'),
    c('Criteria', 'Criteria', 'OB', ['criteria', 'requirements to earn']),
    c('Alignment', 'Alignment', 'OB', ['aligned to', 'alignment'], null, 'Links an achievement to an outcome in a framework (a CASE item, often).'),
    c('Evidence', 'Evidence', 'OB', ['evidence', 'portfolio', 'artefact', 'artifact']),
    c('Result', 'Result', 'OB', ['result', 'score', 'grade', 'mark'], null, 'How well someone did: a grade, a level on a rubric, a score.'),
    c('Profile', 'Issuer or earner', 'OB', ['issuer', 'earner', 'recipient'], null, 'Who gives the badge, and who earned it.'),
  ],
};
