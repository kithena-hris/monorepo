'use server';

import { SignatureMark } from '@kithena/contracts';

import { keepMySignature } from '../../../lib/my-signature';
import { documents, people, timeOff } from '../../../lib/people';
import { signingOrigin } from '../../../lib/signing-origin';
import { requestExport } from '../people/actions';
import { serverWords } from '../../../lib/server-words';
import type { T } from '@reach/ui/i18n';
import { formatList } from '@reach/ui/intl';

/**
 * What the Documents screens' buttons do: server actions, each one operation
 * sent to Documents through the router as the person signed in (DOC-030), as
 * Time Off's are. The browser chooses the arguments, never the operation;
 * Documents validates every one again and decides whether this person may.
 * Files never pass through here: the browser PUTs them to the bucket with the
 * link `startUpload` answers (Documents PRD §8.1).
 */

export type Outcome = { readonly ok: true } | { readonly ok: false; readonly message: string };
export type Created =
  { readonly ok: true; readonly id: string } | { readonly ok: false; readonly message: string };

const outcome = (a: { ok: boolean; message?: string }, t: T): Outcome =>
  a.ok
    ? { ok: true }
    : {
        ok: false,
        message: a.message ?? t('app.app.documents.actions.documents_refused', 'Documents refused'),
      };

/**
 * An HR queue after `after` (the last page's `next`), as the Compliance list
 * scrolls: Documents answers HR alone, and anybody else an empty page.
 */
export async function queuePage(queue: string, after: string): Promise<unknown> {
  const answer = await documents<unknown>('DocumentsQueue', { queue, after });
  return answer.ok ? answer.data : null;
}

/**
 * The library's list after `after`, as it scrolls: the same view, search,
 * conditions, order and grouping its first page was read with.
 */
export async function rowsPage(
  list: Readonly<Record<string, string | boolean | null>>,
  after: string,
): Promise<unknown> {
  const answer = await documents<unknown>('DocumentsRows', { ...list, after });
  return answer.ok ? answer.data : null;
}

export interface PresignedPut {
  readonly uploadId: string;
  readonly url: string;
  readonly method: 'PUT';
  readonly headers: Readonly<Record<string, string>>;
}

/** Where the browser puts a file before filing it. */
export async function startUpload(file: {
  name: string;
  mediaType: string;
  size: number;
}): Promise<{ ok: true; put: PresignedPut } | { ok: false; message: string }> {
  const a = await documents<PresignedPut>('StartDocumentsUpload', { input: file });
  return a.ok ? { ok: true, put: a.data } : { ok: false, message: a.message };
}

export interface FileRef {
  readonly uploadId: string;
  readonly name: string;
  readonly mediaType: string;
}

export interface UploadInput {
  readonly title: string;
  readonly typeKey: string | null;
  readonly subjectPersonId: string | null;
  readonly sectionId: string | null;
  readonly expiresOn: string | null;
  readonly requestId: string | null;
  readonly upload: FileRef;
}

export async function uploadDocument(input: UploadInput): Promise<Created> {
  const a = await documents<{ id: string }>('UploadDocument', { input });
  return a.ok ? { ok: true, id: a.data.id } : { ok: false, message: a.message };
}

export async function addVersion(
  documentId: string,
  upload: FileRef,
  note: string | null,
): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('AddDocumentVersion', { documentId, input: { upload, note } }), t);
}

export interface GrantInput {
  readonly grantee:
    | { readonly kind: 'member'; readonly personId: string }
    | { readonly kind: 'team'; readonly teamKey: string }
    | { readonly kind: 'everyone' };
  readonly permission: 'view' | 'edit';
  readonly endsOn: string | null;
}

export async function shareDocument(
  documentId: string,
  grants: readonly GrantInput[],
): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('ShareDocument', { documentId, input: { grants } }), t);
}

export async function setConfidential(documentId: string, on: boolean): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('SetDocumentConfidential', { documentId, input: { on } }), t);
}

export async function renameDocument(documentId: string, title: string): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('RenameDocument', { documentId, input: { title } }), t);
}

export async function setExpiry(documentId: string, expiresOn: string | null): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('SetDocumentExpiry', { documentId, input: { expiresOn } }), t);
}

export async function deleteDocument(documentId: string): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('DeleteDocument', { documentId }), t);
}

export async function restoreDocument(documentId: string): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('RestoreDocument', { documentId }), t);
}

export async function requestAccess(documentId: string, reason: string): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('RequestDocumentAccess', { documentId, input: { reason } }), t);
}

export async function decideAccess(requestId: string, grant: boolean): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('DecideDocumentAccess', { requestId, input: { grant } }), t);
}

export async function createSection(input: {
  name: string;
  kind: 'personal' | 'company';
  documentIds: readonly string[];
}): Promise<Created> {
  const a = await documents<{ id: string }>('CreateDocumentSection', { input });
  return a.ok ? { ok: true, id: a.data.id } : { ok: false, message: a.message };
}

export async function changeSection(
  sectionId: string,
  input: { name?: string; add?: readonly string[]; remove?: readonly string[]; delete?: boolean },
): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('ChangeDocumentSection', { sectionId, input }), t);
}

export async function askForDocument(input: {
  personId: string;
  typeKey: string;
  dueOn: string | null;
  message: string;
}): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('AskForDocument', { input }), t);
}

export async function remindRequest(requestId: string): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('RemindDocumentRequest', { requestId }), t);
}

export async function cancelRequest(requestId: string): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('CancelDocumentRequest', { requestId }), t);
}

export async function placeHold(name: string, documentIds: readonly string[]): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('PlaceLegalHold', { input: { name, documentIds } }), t);
}

export async function liftHold(holdId: string): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('LiftLegalHold', { holdId }), t);
}

export async function confirmDeletion(documentIds: readonly string[]): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('ConfirmDocumentDeletion', { input: { documentIds } }), t);
}

export async function saveType(type: Record<string, unknown>, archived: boolean): Promise<Outcome> {
  const t = await serverWords();
  return outcome(
    await documents('SaveDocumentType', { typeKey: type['key'], input: { type, archived } }),
    t,
  );
}

export async function setAccessSettings(input: Record<string, unknown>): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('SetDocumentAccessSettings', { input }), t);
}

export async function setAskAfterUpload(ask: boolean): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('SetAskAfterUpload', { input: { ask } }), t);
}

/** A link to a version's copy for ten minutes: watermarked when Confidential. */
export async function fileLink(
  documentId: string,
  mode: 'view' | 'download',
  version: number | null = null,
): Promise<
  | {
      readonly ok: true;
      readonly url: string;
      readonly fileName: string;
      readonly mediaType: string;
    }
  | { readonly ok: false; readonly message: string }
> {
  const a = await documents<{
    fileName: string;
    mediaType: string;
    url: string | null;
    base64: string | null;
  }>('DocumentsFile', { documentId, mode, version, device: 'web' });
  if (!a.ok) return { ok: false, message: a.message };
  // A signed link where the store gives one; otherwise the shell's own route
  // streams the bytes (`api/documents/[documentId]/file`), never a data URL:
  // megabytes of base64 in the page's own payload is what made a document
  // page slow to arrive, and a URL the browser fetches is cached by version.
  const url =
    a.data.url ??
    `/api/documents/${encodeURIComponent(documentId)}/file?mode=${mode}${
      version === null ? '' : `&version=${String(version)}`
    }`;
  return { ok: true, url, fileName: a.data.fileName, mediaType: a.data.mediaType };
}

/** A version's bytes, for the shell's file route: what `fileLink` points at when the store has no link. */
export async function fileBytes(
  documentId: string,
  mode: 'view' | 'download',
  version: number | null,
): Promise<{
  readonly bytes: Uint8Array;
  readonly mediaType: string;
  readonly fileName: string;
} | null> {
  const a = await documents<{
    fileName: string;
    mediaType: string;
    url: string | null;
    base64: string | null;
  }>('DocumentsFile', { documentId, mode, version, device: 'web' });
  if (!a.ok || a.data.base64 === null) return null;
  return {
    bytes: Buffer.from(a.data.base64, 'base64'),
    mediaType: a.data.mediaType,
    fileName: a.data.fileName,
  };
}

/* ------------------------------------------------- signatures (K1–K10) -- */

/** Where a signing link points and whose name is on the email: this company's own host. */
const origin = signingOrigin;

export interface SignerInput {
  readonly personId: string | null;
  readonly email: string | null;
  readonly name: string | null;
  readonly order: number;
  readonly allowDelegate: boolean;
}

export interface FieldInput {
  readonly id: string;
  readonly signerId: string;
  readonly kind: 'signature' | 'initials' | 'date' | 'name' | 'title' | 'checkbox' | 'text';
  readonly page: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly required: boolean;
  readonly label: string | null;
}

export async function sendForSignature(
  documentId: string,
  input: {
    signers: readonly SignerInput[];
    fields: readonly FieldInput[];
    message: string;
    dueOn: string | null;
  },
): Promise<Created> {
  const a = await documents<{ id: string }>('SendForSignature', {
    documentId,
    input: { ...input, ...(await origin()) },
  });
  return a.ok ? { ok: true, id: a.data.id } : { ok: false, message: a.message };
}

export type Mark =
  | {
      readonly kind: 'typed';
      readonly text: string;
      readonly style?: 'flowing' | 'light' | 'bold';
    }
  | { readonly kind: 'drawn'; readonly path: string };

export async function signEnvelope(
  envelopeId: string,
  signature: Mark,
  values: Readonly<Record<string, string>>,
  /** The signer's own day, from their browser: this runs on the server, whose day may differ. */
  day: string,
  /** The Signature ID their screen printed under each box as it was filled. */
  traceId?: string,
): Promise<
  { ok: true; completed: boolean; next: readonly string[] } | { ok: false; message: string }
> {
  const a = await documents<{ completed: boolean; next: readonly string[] }>('SignEnvelope', {
    envelopeId,
    input: {
      signature,
      values,
      day,
      ...(traceId === undefined ? {} : { traceId }),
      ...(await origin()),
    },
  });
  return a.ok
    ? { ok: true, completed: a.data.completed, next: a.data.next }
    : { ok: false, message: a.message };
}

export async function declineEnvelope(envelopeId: string, reason: string): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('DeclineEnvelope', { envelopeId, input: { reason } }), t);
}

export async function askEnvelopeSender(envelopeId: string, question: string): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('AskEnvelopeSender', { envelopeId, input: { question } }), t);
}

export async function voidEnvelope(envelopeId: string, reason: string): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('VoidEnvelope', { envelopeId, input: { reason } }), t);
}

/** K8: an email to whoever it waits on now, and nobody else. */
export async function remindEnvelope(envelopeId: string): Promise<Outcome> {
  const t = await serverWords();
  return outcome(
    await documents('RemindEnvelope', { envelopeId, input: { ...(await origin()) } }),
    t,
  );
}

export async function reassignSigner(
  envelopeId: string,
  signerId: string,
  personId: string,
): Promise<Outcome> {
  const t = await serverWords();
  return outcome(
    await documents('ReassignEnvelopeSigner', { envelopeId, input: { signerId, personId } }),
    t,
  );
}

export async function sealEnvelope(envelopeId: string): Promise<Outcome> {
  const t = await serverWords();
  const { companyName } = await origin();
  return outcome(await documents('SealEnvelope', { envelopeId, input: { companyName } }), t);
}

/** The version being signed, as a link that lasts minutes. */
export async function envelopeFileLink(
  envelopeId: string,
): Promise<
  { readonly ok: true; readonly url: string } | { readonly ok: false; readonly message: string }
> {
  const a = await documents<{ mediaType: string; url: string | null; base64: string | null }>(
    'DocumentsEnvelopeFile',
    { envelopeId },
  );
  if (!a.ok) return { ok: false, message: a.message };
  // The shell's route streams it where the store gives no link (`fileLink`).
  return {
    ok: true,
    url: a.data.url ?? `/api/documents/envelopes/${encodeURIComponent(envelopeId)}/file`,
  };
}

/** The version being signed, as bytes, for the shell's envelope file route. */
export async function envelopeFileBytes(
  envelopeId: string,
): Promise<{ readonly bytes: Uint8Array; readonly mediaType: string } | null> {
  const a = await documents<{ mediaType: string; url: string | null; base64: string | null }>(
    'DocumentsEnvelopeFile',
    { envelopeId },
  );
  if (!a.ok || a.data.base64 === null) return null;
  return { bytes: Buffer.from(a.data.base64, 'base64'), mediaType: a.data.mediaType };
}

/* ---------------------------------------------- acknowledgements (F2, F3) -- */

export async function sendForAcknowledgement(
  documentId: string,
  audience:
    | { kind: 'everyone' }
    | { kind: 'teams'; teamKeys: readonly string[] }
    | { kind: 'people'; personIds: readonly string[] },
  dueOn: string | null,
): Promise<Created> {
  const a = await documents<{ id: string }>('SendForAcknowledgement', {
    documentId,
    input: { audience, dueOn },
  });
  return a.ok ? { ok: true, id: a.data.id } : { ok: false, message: a.message };
}

export async function acknowledgeDocument(campaignId: string): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('AcknowledgeDocument', { campaignId }), t);
}

/* ------------------------------------- Kithena reading (DOC-050 to 056) -- */

/** An answer read, or why not: its shape is the remote's (`types.ts`). */
export type Read<T> =
  { readonly ok: true; readonly data: T } | { readonly ok: false; readonly message: string };

const read = <T>(a: { ok: true; data: T } | { ok: false; message: string }): Read<T> =>
  a.ok ? { ok: true, data: a.data } : { ok: false, message: a.message };

/** D1: asked for after the page shows, so a slow model never holds it up. */
export async function summarizeDocument(documentId: string): Promise<Read<unknown>> {
  return read(await documents('DocumentSummary', { documentId }));
}

export async function askDocument(documentId: string, question: string): Promise<Read<unknown>> {
  return read(await documents('AskDocument', { documentId, input: { question } }));
}

export async function askDocuments(question: string): Promise<Read<unknown>> {
  return read(await documents('AskDocuments', { input: { question } }));
}

export async function compareVersions(
  documentId: string,
  from: number,
  to: number,
): Promise<Read<unknown>> {
  return read(await documents('CompareDocumentVersions', { documentId, from, to }));
}

export async function suggestFiling(uploadId: string, name: string): Promise<Read<unknown>> {
  return read(await documents('SuggestDocumentFiling', { uploadId, input: { name } }));
}

export async function describeType(text: string): Promise<Read<unknown>> {
  return read(await documents('DescribeDocumentType', { input: { text } }));
}

export async function setAiSettings(input: Record<string, boolean>): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('SetDocumentsAiSettings', { input }), t);
}

/* ------------------------------------------- with People (DOC-057 to 064) -- */

const EXPORT_TYPES: Readonly<Record<string, string>> = {
  csv: 'text/csv',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
};

/** Inside a request: the bytes Documents takes without a bucket, as tests do. */
const MAX_INLINE = 25 * 1024 * 1024;

/**
 * G2: People's export kept as a document rather than a download: People
 * builds it as the person, Documents files it as "Export from People",
 * Confidential to HR and deleted after 90 days by its type.
 */
export async function keepExport(choice: Parameters<typeof requestExport>[0]): Promise<Created> {
  const t = await serverWords();
  // People's export is run here, never handed in: the link fetched is People's own.
  const exported = await requestExport(choice);
  if (!exported.ok) return exported;
  const link = exported.links[0];
  if (link === undefined)
    return {
      ok: false,
      message: t('app.app.documents.actions.people_made_no_file', 'People made no file'),
    };
  const response = await fetch(link.url).catch(() => null);
  if (response === null || !response.ok)
    return {
      ok: false,
      message: t(
        'app.app.documents.actions.the_export_could_not_be_read',
        'The export could not be read',
      ),
    };
  const bytes = Buffer.from(await response.arrayBuffer());
  // ponytail: inline up to 25 MB; a presigned PUT from here when exports grow past it.
  if (bytes.length > MAX_INLINE)
    return {
      ok: false,
      message: t(
        'app.app.documents.actions.exports_over_25_mb_are_downloaded',
        'Exports over 25 MB are downloaded',
      ),
    };
  const a = await documents<{ id: string }>('UploadDocument', {
    input: {
      title: link.name.replace(/\.[^.]+$/u, ''),
      typeKey: 'people_export',
      file: {
        name: link.name,
        mediaType: EXPORT_TYPES[link.name.split('.').pop() ?? ''] ?? 'application/octet-stream',
        base64: bytes.toString('base64'),
      },
    },
  });
  return a.ok ? { ok: true, id: a.data.id } : { ok: false, message: a.message };
}

const SPREADSHEETS = new Set(['text/csv', EXPORT_TYPES['xlsx']]);

/** G4: the spreadsheets this person may open in Documents, for People's import to offer. */
export async function importableDocuments(): Promise<
  readonly { readonly id: string; readonly name: string; readonly detail: string }[]
> {
  const t = await serverWords();
  const a = await documents<{
    rows: readonly {
      id: string;
      title: string;
      typeName: string | null;
      mediaType: string | null;
      updatedAt: string;
      deletedAt: string | null;
    }[];
  }>('DocumentsLibrary', { show: 'all' });
  if (!a.ok) return [];
  return a.data.rows
    .filter((r) => r.deletedAt === null && SPREADSHEETS.has(r.mediaType ?? ''))
    .slice(0, 20)
    .map((r) => ({
      id: r.id,
      name: r.title,
      detail: `${r.typeName ?? t('app.app.documents.actions.your_document', 'Your document')} · ${new Date(r.updatedAt).toLocaleDateString(t.language, { day: 'numeric', month: 'short', year: 'numeric' })}`,
    }));
}

/**
 * G4: a spreadsheet in Documents handed to People's import as its upload:
 * read from Documents as the person (who must be able to download it) and
 * put where People's import expects a file. The bytes never reach a browser.
 */
export async function importFromDocuments(
  documentId: string,
): Promise<
  | { readonly ok: true; readonly uploadId: string }
  | { readonly ok: false; readonly message: string }
> {
  const t = await serverWords();
  const file = await documents<{
    fileName: string;
    url: string | null;
    base64: string | null;
  }>('DocumentsFile', { documentId, mode: 'download', version: null, device: 'web' });
  if (!file.ok) return file;
  let bytes: Buffer;
  if (file.data.url !== null) {
    const response = await fetch(file.data.url).catch(() => null);
    if (response === null || !response.ok) {
      return {
        ok: false,
        message: t(
          'app.app.documents.actions.the_file_could_not_be_read_from',
          'The file could not be read from Documents',
        ),
      };
    }
    bytes = Buffer.from(await response.arrayBuffer());
  } else {
    bytes = Buffer.from(file.data.base64 ?? '', 'base64');
  }
  const target = await people<{
    uploadId: string;
    url: string;
    method: string;
    headers: { name: string; value: string }[];
  }>('StartImportUpload', { name: file.data.fileName.slice(0, 255), size: bytes.length });
  if (!target.ok) return target;
  const put = await fetch(target.data.url, {
    method: target.data.method,
    headers: Object.fromEntries(target.data.headers.map((h) => [h.name, h.value])),
    body: new Uint8Array(bytes),
  }).catch(() => null);
  if (put === null || !put.ok)
    return {
      ok: false,
      message: t(
        'app.app.documents.actions.the_file_could_not_be_handed_to',
        'The file could not be handed to People',
      ),
    };
  return { ok: true, uploadId: target.data.uploadId };
}

/* ------------------------------------------ with Time Off (DOC-063, J3–J5) -- */

const NOTE_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

interface NoteRow {
  readonly id: string;
  readonly title: string;
  readonly kind: string;
  readonly typeKey: string | null;
  readonly mediaType: string | null;
  readonly updatedAt: string;
  readonly mine: boolean;
  readonly aboutMe: boolean;
  readonly deletedAt: string | null;
}

/**
 * J5: what this person already has in Documents that could be the note a
 * request asks for: their sick notes first, then their own PDFs and photos,
 * newest first. Documents decides what they may open.
 */
export async function notesToAttach(
  personId: string,
): Promise<readonly { readonly id: string; readonly name: string; readonly detail: string }[]> {
  const t = await serverWords();
  // The viewer's own, from their library; somebody else's (HR's, MH4) from their file.
  const library = await documents<{
    viewer: { personId: string | null };
    rows: readonly NoteRow[];
  }>('DocumentsLibrary', { show: 'all' });
  if (!library.ok) return [];
  const own = library.data.viewer.personId === personId;
  const file = own
    ? null
    : await documents<{ rows: readonly NoteRow[] }>('DocumentsPersonFile', { personId });
  const rows = own ? library.data.rows : file?.ok === true ? file.data.rows : [];
  const usable = rows.filter(
    (r) =>
      r.deletedAt === null &&
      (own ? r.mine || r.aboutMe : true) &&
      (r.kind === 'Medical' || (own && r.typeKey === null && NOTE_TYPES.has(r.mediaType ?? ''))),
  );
  return usable
    .toSorted((x, y) => Number(y.kind === 'Medical') - Number(x.kind === 'Medical'))
    .slice(0, 10)
    .map((r) => ({
      id: r.id,
      name: r.title,
      detail: `${r.kind === 'Medical' ? t('app.app.documents.actions.sick_note', 'Sick note') : t('app.app.documents.actions.your_document', 'Your document')} · ${new Date(r.updatedAt).toLocaleDateString(t.language, { day: 'numeric', month: 'short' })}`,
    }));
}

/** J3, J5: the note is the document's id; Time Off says only that one arrived. */
export async function attachNoteFromDocuments(
  requestId: string,
  documentId: string,
): Promise<Outcome> {
  const t = await serverWords();
  return outcome(
    await timeOff('AttachTimeOffNote', { requestId, input: { fileId: documentId } }),
    t,
  );
}

/**
 * J3: a note photographed or chosen now: filed in Documents as the person's
 * sick note (HR only, read for its dates alone), then attached to the request.
 */
export async function attachNewNote(
  requestId: string,
  file: File,
  personId: string,
): Promise<Outcome> {
  const t = await serverWords();
  if (file.size > MAX_INLINE)
    return {
      ok: false,
      message: t('app.app.documents.actions.notes_are_up_to_25_mb', 'Notes are up to 25 MB'),
    };
  const filed = await documents<{ id: string }>('UploadDocument', {
    input: {
      title: t('app.app.documents.actions.sick_note', 'Sick note'),
      typeKey: 'sick_note',
      subjectPersonId: personId,
      file: {
        name: file.name,
        mediaType: file.type,
        base64: Buffer.from(await file.arrayBuffer()).toString('base64'),
      },
    },
  });
  if (!filed.ok) return filed;
  return attachNoteFromDocuments(requestId, filed.data.id);
}

/* --------------------------------------------- record from a document (G5) -- */

/** People's kinds of value a document states in words a person checks. */
const FILLABLE = new Set(['text', 'number', 'decimal', 'date', 'email', 'phone', 'url']);

interface ProfileField {
  readonly key: string;
  readonly label: string;
  readonly dataType: string;
  readonly readOnly: boolean;
}
type ProfileEntry = { readonly key: string } & Readonly<Record<string, unknown>>;

/** One field as G5 lists it: People's value beside the document's, with its page. */
export interface RecordRow {
  readonly key: string;
  readonly label: string;
  readonly current: string | null;
  readonly found: { readonly value: string; readonly page: number } | null;
}

const shown = (e: ProfileEntry | undefined, t: T): string | null => {
  if (e === undefined) return null;
  if (typeof e['text'] === 'string') return e['text'];
  if (typeof e['flag'] === 'boolean')
    return e['flag']
      ? t('app.app.documents.actions.yes', 'Yes')
      : t('app.app.documents.actions.no', 'No');
  if (Array.isArray(e['items'])) return formatList(e['items'].map(String));
  return null;
};

/**
 * G5, MP3, K9: what a document says beside what People holds for the person
 * it is about. People says which fields this viewer may change and what they
 * hold; Documents reads the document for those names, each with its page.
 * Nothing is written here.
 */
export async function recordFromDocument(documentId: string): Promise<
  Read<{
    readonly personId: string;
    readonly name: string;
    readonly rows: readonly RecordRow[];
  }>
> {
  const t = await serverWords();
  const doc = await documents<{
    document: { row: { subject: { personId: string; name: string } | null } } | null;
  }>('DocumentsDocument', { documentId });
  if (!doc.ok) return doc;
  const subject = doc.data.document?.row.subject ?? null;
  if (subject === null)
    return {
      ok: false,
      message: t(
        'app.app.documents.actions.this_document_is_about_nobody',
        'This document is about nobody',
      ),
    };
  const profile = await people<{
    sections: readonly { fields: readonly ProfileField[] }[];
    values: readonly ProfileEntry[];
  }>('Profile', { personId: subject.personId });
  if (!profile.ok) return profile;
  const fields = profile.data.sections
    .flatMap((s) => s.fields)
    .filter((f) => !f.readOnly && FILLABLE.has(f.dataType))
    .slice(0, 40);
  if (fields.length === 0)
    return {
      ok: false,
      message: t(
        'app.app.documents.actions.there_is_nothing_here_you_can_change',
        'There is nothing here you can change',
      ),
    };
  const read = await documents<{
    available: boolean;
    fields: readonly { name: string; value: string; page: number }[];
  }>('ReadDocumentFields', { documentId, input: { names: fields.map((f) => f.label) } });
  if (!read.ok) return read;
  const values = new Map(profile.data.values.map((v) => [v.key, v]));
  const found = new Map(read.data.fields.map((f) => [f.name, f]));
  return {
    ok: true,
    data: {
      personId: subject.personId,
      name: subject.name,
      rows: fields.map((f) => {
        const hit = found.get(f.label);
        return {
          key: f.key,
          label: f.label,
          current: shown(values.get(f.key), t),
          found: hit === undefined ? null : { value: hit.value, page: hit.page },
        };
      }),
    },
  };
}

/* ------------------------------------------------- splitting a scan (C2) -- */

export async function proposeSplit(upload: FileRef): Promise<Read<unknown>> {
  return read(await documents('ProposeDocumentSplit', { input: { upload } }));
}

export async function fileSplit(
  upload: FileRef,
  parts: readonly Record<string, unknown>[],
): Promise<Outcome> {
  const t = await serverWords();
  return outcome(await documents('FileDocumentSplit', { input: { upload, parts } }), t);
}

/* --------------------------------------- a letter that changes a record (J7) -- */

/**
 * J7: what a letter about somebody says that People would act on: the last
 * working day, with its page. Nothing is written here.
 */
export async function letterOutcome(documentId: string): Promise<
  Read<{
    readonly personId: string;
    readonly name: string;
    readonly lastWorkingDay: { readonly value: string; readonly page: number } | null;
  }>
> {
  const t = await serverWords();
  const doc = await documents<{
    document: { row: { subject: { personId: string; name: string } | null } } | null;
  }>('DocumentsDocument', { documentId });
  if (!doc.ok) return doc;
  const subject = doc.data.document?.row.subject ?? null;
  if (subject === null)
    return {
      ok: false,
      message: t(
        'app.app.documents.actions.this_letter_is_about_nobody',
        'This letter is about nobody',
      ),
    };
  const read = await documents<{
    fields: readonly { name: string; value: string; page: number }[];
  }>('ReadDocumentFields', { documentId, input: { names: ['Last working day'] } });
  if (!read.ok) return read;
  const day = read.data.fields.find((f) => /^\d{4}-\d{2}-\d{2}$/u.test(f.value));
  return {
    ok: true,
    data: {
      personId: subject.personId,
      name: subject.name,
      lastWorkingDay: day === undefined ? null : { value: day.value, page: day.page },
    },
  };
}

/* ---------------------------------- documents that answer HR (J1, J2, J6) -- */

/** A detail People is waiting for from the person signed in: asked for by HR, or missing. */
export interface Waiting {
  readonly key: string;
  readonly label: string;
  readonly asked: boolean;
}

/** J1, J2, J6: what People is waiting for from the viewer that a document could say. */
export async function waitingFor(): Promise<readonly Waiting[]> {
  const profile = await people<{
    sections: readonly { fields: readonly (ProfileField & { missing: boolean })[] }[];
    requests: readonly { key: string; label: string }[];
  }>('Profile', { personId: null });
  if (!profile.ok) return [];
  const asked = new Set(profile.data.requests.map((r) => r.key));
  return profile.data.sections
    .flatMap((s) => s.fields)
    .filter((f) => !f.readOnly && FILLABLE.has(f.dataType) && (asked.has(f.key) || f.missing))
    .slice(0, 40)
    .map((f) => ({ key: f.key, label: f.label, asked: asked.has(f.key) }));
}

/** How many documents one look reads, and how many of them at a time. */
const LOOK_IN = 12;
const AT_ONCE = 3;

/** One answer found: the detail, its value, and the document and page it is on. */
export interface Found {
  readonly key: string;
  readonly label: string;
  readonly asked: boolean;
  readonly value: string;
  readonly page: number;
  readonly documentId: string;
}

/**
 * J1, J2: the viewer's own documents read for what People is waiting for,
 * the first value found for each. Read for the viewer alone; nothing is sent
 * to People until they save it.
 */
export async function lookFor(documentIds: readonly string[]): Promise<Read<readonly Found[]>> {
  const waiting = await waitingFor();
  if (waiting.length === 0) return { ok: true, data: [] };
  const found = new Map<string, Found>();
  const ids = documentIds.slice(0, LOOK_IN);
  // ponytail: twelve documents, three at a time; a job when people keep more.
  for (let at = 0; at < ids.length; at += AT_ONCE) {
    const left = waiting.filter((w) => !found.has(w.key));
    // Everything found: the documents left are not read at all.
    if (left.length === 0) break;
    const reads = await Promise.all(
      ids.slice(at, at + AT_ONCE).map(async (documentId) => ({
        documentId,
        read: await documents<{
          fields: readonly { name: string; value: string; page: number }[];
        }>('ReadDocumentFields', { documentId, input: { names: left.map((w) => w.label) } }),
      })),
    );
    // In the order asked, so the newest document's value is the one kept.
    for (const { documentId, read } of reads) {
      if (!read.ok) continue;
      for (const f of read.data.fields) {
        const w = left.find((x) => x.label === f.name);
        if (w !== undefined && !found.has(w.key)) {
          found.set(w.key, { ...w, value: f.value, page: f.page, documentId });
        }
      }
    }
  }
  return { ok: true, data: [...found.values()] };
}

/* ------------------------------------------- letters from a template (G3) -- */

/** Each of a person's record values by its label, as People shows them to the viewer. */
async function valuesOf(personId: string): Promise<ReadonlyMap<string, string> | null> {
  const t = await serverWords();
  const profile = await people<{
    sections: readonly { fields: readonly ProfileField[] }[];
    values: readonly ProfileEntry[];
  }>('Profile', { personId });
  if (!profile.ok) return null;
  const entries = new Map(profile.data.values.map((v) => [v.key, v]));
  const out = new Map<string, string>();
  for (const f of profile.data.sections.flatMap((s) => s.fields)) {
    const value = shown(entries.get(f.key), t);
    if (value !== null && value.trim() !== '') out.set(f.label.toLowerCase(), value);
  }
  return out;
}

/** One person's values for a template's fields, by the template's own spelling of each. */
const fill = (fields: readonly string[], values: ReadonlyMap<string, string>) =>
  Object.fromEntries(
    fields.flatMap((f) => {
      const v = values.get(f.toLowerCase());
      return v === undefined ? [] : [[f, v]];
    }),
  );

/**
 * G3: one letter as it will read, for the first person chosen, and which
 * fields each person's record cannot fill. Nothing is written.
 */
export async function previewLetters(
  templateId: string,
  personIds: readonly string[],
): Promise<
  Read<{
    readonly preview: string;
    readonly missing: readonly { readonly personId: string; readonly fields: readonly string[] }[];
  }>
> {
  const template = await documents<{ text: string; fields: string[] }>('DocumentTemplate', {
    documentId: templateId,
  });
  if (!template.ok) return template;
  const { text, fields } = template.data;
  const missing: { personId: string; fields: string[] }[] = [];
  let preview = text;
  for (const [i, personId] of personIds.slice(0, 100).entries()) {
    const values = await valuesOf(personId);
    const filled = values === null ? {} : fill(fields, values);
    const lacking = fields.filter((f) => !(f in filled));
    if (lacking.length > 0) missing.push({ personId, fields: lacking });
    if (i === 0) {
      preview = fields.reduce(
        (t, f) =>
          t.replaceAll(
            new RegExp(`\\{\\{\\s*${f.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}\\s*\\}\\}`, 'gu'),
            filled[f] ?? `{{${f}}}`,
          ),
        text,
      );
    }
  }
  return { ok: true, data: { preview, missing } };
}

/** G3: the letters made, filed to each person and, when asked, sent to them to sign. */
export async function generateLetters(
  templateId: string,
  title: string,
  personIds: readonly string[],
  sign: boolean,
): Promise<Read<{ readonly ids: readonly string[] }>> {
  const template = await documents<{ fields: string[] }>('DocumentTemplate', {
    documentId: templateId,
  });
  if (!template.ok) return template;
  const letters = [];
  for (const personId of personIds.slice(0, 100)) {
    const values = await valuesOf(personId);
    letters.push({ personId, values: values === null ? {} : fill(template.data.fields, values) });
  }
  return read(
    await documents<{ readonly ids: readonly string[] }>('GenerateLetters', {
      documentId: templateId,
      input: { title, letters, sign, ...(await origin()) },
    }),
  );
}

/* ------------------------------------------- drafted with Kithena (§14.2) -- */

/** One turn of the conversation: what was said, and the draft so far; Kithena keeps neither. */
export async function draftDocument(turn: {
  readonly messages: readonly { readonly role: 'user' | 'assistant'; readonly text: string }[];
  readonly draft: Readonly<Record<string, unknown>> | null;
}): Promise<Read<unknown>> {
  const { companyName } = await origin();
  return read(await documents('DraftDocument', { input: { ...turn, companyName } }));
}

/** The draft drawn as a PDF and filed; sent to its signers when asked. */
export async function fileDraft(
  draft: Readonly<Record<string, unknown>>,
  send: boolean,
): Promise<Read<{ readonly id: string; readonly envelopeId: string | null }>> {
  return read(
    await documents<{ readonly id: string; readonly envelopeId: string | null }>('FileDraft', {
      input: { ...draft, send, ...(await origin()) },
    }),
  );
}

/** The draft drawn as `fileDraft` would file it, as a URL the viewer opens. */
export async function previewDraft(
  draft: Readonly<Record<string, unknown>>,
): Promise<Read<{ readonly url: string }>> {
  const a = await documents<{ readonly base64: string; readonly mediaType: string }>(
    'PreviewDraft',
    { input: draft },
  );
  return a.ok
    ? { ok: true, data: { url: `data:${a.data.mediaType};base64,${a.data.base64}` } }
    : { ok: false, message: a.message };
}

/* ------------------------------------- a certificate that unlocks leave (J4) -- */

/** Which of a person's leave types an event entitles them to: by its category, else its name. */
const EVENTS: readonly {
  readonly event: RegExp;
  readonly category?: string;
  readonly name: RegExp;
}[] = [
  {
    event: /birth|born|adopt/iu,
    category: 'parental_leave',
    name: /parent|maternity|paternity|birth|adopt/iu,
  },
  { event: /marri|wedding|civil partnership/iu, name: /marri|wedding|partnership/iu },
  { event: /death|bereave|funeral|passed away/iu, name: /bereave|death|funeral|compassion/iu },
  { event: /move|relocat|new home/iu, name: /mov|relocat/iu },
];

/**
 * J4: the event a certificate records and its date, each with its page, and
 * the leave type of the viewer's own that it entitles them to. Time Off's
 * request page then takes the type and the day; nothing is requested here.
 */
export async function certificateLeave(documentId: string): Promise<
  Read<{
    readonly event: string | null;
    readonly date: string | null;
    readonly page: number | null;
    readonly leaveType: { readonly key: string; readonly name: string } | null;
  }>
> {
  const read = await documents<{
    fields: readonly { name: string; value: string; page: number }[];
  }>('ReadDocumentFields', { documentId, input: { names: ['Event', 'Date of the event'] } });
  if (!read.ok) return read;
  const event = read.data.fields.find((f) => f.name === 'Event') ?? null;
  const date = read.data.fields.find(
    (f) => f.name === 'Date of the event' && /^\d{4}-\d{2}-\d{2}$/u.test(f.value),
  );
  const panel = await timeOff<{
    leaveTypes: readonly { key: string; name: string; category: string }[];
  }>('TimeOffRequestPanel', {});
  const rule = event === null ? undefined : EVENTS.find((e) => e.event.test(event.value));
  const leaveType =
    rule === undefined || !panel.ok
      ? undefined
      : (panel.data.leaveTypes.find(
          (t) => rule.category !== undefined && t.category === rule.category,
        ) ?? panel.data.leaveTypes.find((t) => rule.name.test(t.name)));
  return {
    ok: true,
    data: {
      event: event?.value ?? null,
      date: date?.value ?? null,
      page: date?.page ?? event?.page ?? null,
      leaveType: leaveType === undefined ? null : { key: leaveType.key, name: leaveType.name },
    },
  };
}

/**
 * Their own signature, made or changed from Signatures: kept on their record
 * as their own change, so it waits for HR where the field needs approval.
 */
export async function setSignature(
  mark: Mark,
): Promise<{ ok: true } | { ok: false; message: string }> {
  // What the browser sent is checked to be a signature before it is kept.
  const parsed = SignatureMark.safeParse(mark);
  if (!parsed.success) {
    const t = await serverWords();
    return {
      ok: false,
      message: t('documents.actions.not_a_signature', 'That is not a signature.'),
    };
  }
  const kept = await keepMySignature(parsed.data, false);
  return kept.ok ? { ok: true } : kept;
}

/** K5: a signature adopted while signing, kept on the signer's record where there is none. */
export async function keepSignature(
  mark: Mark,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const kept = await keepMySignature(mark as SignatureMark, true);
  return kept.ok ? { ok: true } : kept;
}
