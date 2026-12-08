import { createHash } from 'node:crypto';
import { projectPrefix } from './projectPaths';

/**
 * Where frame to rig keeps things (docs/design/frame-to-rig.md §5): a cut's folder and the sheet a
 * rig made from a frame takes its images from. No I/O, so the save path can name them without
 * loading the cut's launcher half (`rigFromFrame.ts`, which re-exports them).
 */
export function jobRoot(clientKey: string, projectKey: string, job: string): string {
	return `${projectPrefix(clientKey, projectKey)}/rig-from-frame/${job}`;
}

/**
 * A character sheet (design §12 F2m): a picture of the character the author uploads, which any cut
 * of the project may take a part from. One PNG per sheet, named by its file.
 */
export const CHARACTER_SHEET_NAME = /^[a-z0-9][a-z0-9_-]{0,79}\.png$/;

export function characterSheetsRoot(clientKey: string, projectKey: string): string {
	return `${projectPrefix(clientKey, projectKey)}/rig-character-sheets`;
}

/** What a character sheet's cut names as its clip, so it is no clip's frame. */
const SHEET_CLIP = 'character-sheet:';

export function characterSheetClip(name: string): { id: string; frame: number } {
	return { id: SHEET_CLIP + name, frame: 0 };
}

/** The character sheet a cut was made from, or null when it is a clip's frame. */
export function characterSheetOf(cut: { clip?: { id: string } | null }): string | null {
	const id = cut.clip?.id;
	return id?.startsWith(SHEET_CLIP) ? id.slice(SHEET_CLIP.length) : null;
}

/**
 * A character sheet's cut for a template: one folder, cut again in place, so every rig taking a part
 * from it finds the cut as it is now and the sheet's cuts are found without listing every cut.
 */
export function characterSheetJob(name: string, templateId: string): string {
	return `cs-${createHash('sha1').update(`${name}\n${templateId}`).digest('hex').slice(0, 24)}`;
}

/** Where a sheet's cut records the picture it was cut from: its ETag, bare. */
export const SHEET_PICTURE_FILE = 'picture.json';

/** An ETag as R2 answers it quoted or bare, bare, so two reads of one object compare equal. */
export function bareEtag(etag: string | null | undefined): string {
	return (etag ?? '').replace(/"/g, '');
}

/** The project sheet a rig made from a frame takes its images from (design §5). */
export function partsSheetName(rigName: string): string {
	return `${rigName}_parts`;
}
