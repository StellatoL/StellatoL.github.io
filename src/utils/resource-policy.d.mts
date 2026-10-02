export interface ResourcePolicy {
	deniedPaths: Set<string>;
	deniedHashes: Set<string>;
	unknownFingerprint: boolean;
}
export function loadResourcePolicy(repo?: string): ResourcePolicy;
