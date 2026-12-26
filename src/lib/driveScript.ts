/** The Google Apps Script the manager pastes once at script.google.com. It runs as the manager and saves the
 *  trainees' notes in the Drive folder. Only requests that carry the secret key are accepted. */
export const driveScript = (key: string) => `// Ask Nova: saves the training notes in Google Drive
const KEY = '${key}';

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.key !== KEY) return out({ ok: false, error: 'Wrong key. Copy the script from the app again.' });
    const root = DriveApp.getFolderById(d.folder);
    if (d.action === 'test') {
      root.createFile('ask-nova-test.txt', 'test').setTrashed(true);
      return out({ ok: true, folder: root.getName() });
    }
    const props = PropertiesService.getScriptProperties();
    if (d.action === 'trash') {
      if (props.getProperty(d.note) !== d.id) return out({ ok: false, error: 'This file was not added by Ask Nova' });
      try { DriveApp.getFileById(d.id).setTrashed(true); } catch (gone) {}
      props.deleteProperty(d.note);
      return out({ ok: true });
    }
    if (d.action === 'upload') {
      lock.waitLock(60000);
      const before = props.getProperty(d.note);
      if (before) return out({ ok: true, id: before, url: DriveApp.getFileById(before).getUrl() });
      const found = root.getFoldersByName(d.subfolder);
      const folder = found.hasNext() ? found.next() : root.createFolder(d.subfolder);
      const file = folder.createFile(Utilities.newBlob(Utilities.base64Decode(d.data), d.mime, d.name));
      props.setProperty(d.note, file.getId());
      return out({ ok: true, id: file.getId(), url: file.getUrl() });
    }
    return out({ ok: false, error: 'Unknown action' });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// Press Run once on this function to give the script permission to use Drive.
function allowDrive() {
  const f = DriveApp.createFile('ask-nova-permission-test.txt', 'ok');
  f.setTrashed(true);
}
`
