import { setWorkspaceThemeAction } from "@/app/(workspace)/actions";

export function ThemeSwitch({ theme }: { theme: "light" | "dark" }) {
  return (
    <form action={setWorkspaceThemeAction} aria-label="Workspace theme" className="theme-switch">
      <button name="theme" value="light" aria-pressed={theme === "light"}>Light</button>
      <button name="theme" value="dark" aria-pressed={theme === "dark"}>Dark</button>
    </form>
  );
}
