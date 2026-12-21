// Form field names shared by the guided-exercise editor (client) and its server parser.
export const GUIDED_EXERCISE_TOGGLE_FIELD = "hasGuidedExercise";
export const GUIDED_INTRO_FIELD = "guidedIntro";
export const GUIDED_QUESTION_KEY_FIELD = "guidedQuestionKey";
export const guidedPromptField = (key: string) => `guidedPrompt:${key}`;
export const guidedHintField = (key: string) => `guidedHint:${key}`;
export const guidedAnswerField = (key: string) => `guidedAnswer:${key}`;
export const GUIDED_EXERCISE_MAX_QUESTIONS = 30;
