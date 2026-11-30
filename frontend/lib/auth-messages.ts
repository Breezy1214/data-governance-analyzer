import { PASSWORD_MAX_BYTES, PASSWORD_MIN_CHARACTERS } from "./password-policy";

export const AUTH_MESSAGES = {
  unavailable: "Sign-in is unavailable. Try again.",
  invalid: "Email or password is incorrect.",
  expired: "Your session has ended. Sign in again.",
  forbidden: "This request could not be verified. Reload this page and try again.",
  rateLimited: "Too many attempts. Try again later.",
  invalidInput: "Enter a valid email address and password.",
  offline: "Unable to connect. Try again.",
  invalidEmail: "Enter a valid email address.",
  passwordRules: `Use at least ${PASSWORD_MIN_CHARACTERS} characters, up to ${PASSWORD_MAX_BYTES}. A few unrelated words work well.`,
  passwordBreached: "This password has appeared in a data breach. Choose another.",
  passwordReused: "Choose a password you haven't used here before.",
  linkInvalid: "This link has expired or was already used. Request a new one.",
};
