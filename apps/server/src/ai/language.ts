/** Prompt rules about the language models write in. */

/** The output-language rule shared by prompts that write for the learner. */
export function outputLanguage(language: { code: string; name: string } | null | undefined): string {
  return language
    ? `Output language: write names, definitions and explanations in ${language.name} ("${language.code}"), whatever the language of the material. Keep a technical term in its original form where ${language.name} speakers use it that way (e.g. "BRDF").`
    : "Output language: the language of the material.";
}
