export type SiteConfig = {
	title: string;
	subtitle: string;
	lang: string;
};

export type ProfileConfig = {
	avatar?: string;
	name: string;
	bio?: string;
	links: {
		name: string;
		url: string;
	}[];
};

export type LicenseConfig = {
	enable: boolean;
	name: string;
	url: string;
};

export type ExpressiveCodeConfig = {
	theme: string;
};
