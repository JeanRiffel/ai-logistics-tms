import { ApplicationError } from '../../../shared/errors/application-error.js';
import type { Role } from './permissions.js';

export interface UserProps {
  id: string;
  /** Lowercase. Identifies the user at sign-in. */
  email: string;
  name: string;
  role: Role;
  passwordHash: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}

export const MIN_PASSWORD_LENGTH = 12;

function invalid(path: string, message: string): never {
  throw new ApplicationError('validation', message, {
    details: [{ path: `body.${path}`, message }],
  });
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export function assertPassword(password: string): void {
  if (password.length < MIN_PASSWORD_LENGTH || password.length > 200) {
    invalid('password', `Must have ${MIN_PASSWORD_LENGTH} to 200 characters`);
  }
}

export function newUser(input: {
  id: string;
  email: string;
  name: string;
  role: Role;
  passwordHash: string;
  now: Date;
}): UserProps {
  const email = normalizeEmail(input.email);
  if (!/^[^\s@]+@[^\s@]+$/.test(email) || email.length > 254) {
    invalid('email', 'Not a valid email address');
  }
  const name = input.name.trim();
  if (name.length === 0 || name.length > 100) invalid('name', 'Must have 1 to 100 characters');
  return {
    id: input.id,
    email,
    name,
    role: input.role,
    passwordHash: input.passwordHash,
    active: true,
    createdAt: input.now,
    updatedAt: input.now,
    version: 1,
  };
}
