import fs from "fs";
import {
  APP_DIR, CONFIG_FILE, DATA_ROOT, DEFAULT_BACKUP_DIR, DEFAULT_CV_TEMPLATE, SOURCES_DIR, UPLOAD_ROOT,
  backupDirInfo, cvTemplateInfo,
} from "./paths";

/** Every folder the app uses and where each came from - Settings > Storage & folders. */
export function pathsReport() {
  const backup = backupDirInfo();
  const template = cvTemplateInfo();
  return {
    backupDir: { ...backup, default: DEFAULT_BACKUP_DIR, exists: fs.existsSync(backup.path) },
    cvTemplate: { ...template, default: DEFAULT_CV_TEMPLATE, exists: fs.existsSync(template.path) },
    fixed: {
      dataRoot: DATA_ROOT,
      uploads: UPLOAD_ROOT,
      sources: SOURCES_DIR,
      appDir: APP_DIR,
      configFile: CONFIG_FILE,
    },
  };
}

export type PathsReport = ReturnType<typeof pathsReport>;
