export const demoEmails = [
  "student", "student2", "tech", "tech.elec", "manager", "admin", "superadmin",
].map(name => name + "@campusfix.demo");

export function demoRotation(email: string) {
  return demoEmails.includes(email) ? process.env.DEMO_ROTATION_ID : undefined;
}
