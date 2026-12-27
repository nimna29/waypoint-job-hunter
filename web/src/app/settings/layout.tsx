import { SettingsCrumbs } from "@/components/settings-nav";

/** Every page under Settings gets the same way back. */
export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SettingsCrumbs />
      {children}
    </>
  );
}
