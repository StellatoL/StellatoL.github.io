import type {
	ExpressiveCodeConfig,
	LicenseConfig,
	ProfileConfig,
	SiteConfig,
} from "./types/config";

export const siteConfig: SiteConfig = {
	title: "Stellato的星空",
	subtitle: "学习笔记、技术探索与灵感闪光",
	lang: "zh_CN",
};

export const profileConfig: ProfileConfig = {
	avatar: "/images/avatar.webp",
	name: "Stellato",
	bio: "电信工程学生，记录学习笔记、技术探索和数字花园的长期生长。",
	links: [
		{
			name: "GitHub",
			url: "https://github.com/StellatoL",
		},
	],
};

export const licenseConfig: LicenseConfig = {
	enable: true,
	name: "CC BY-NC-SA 4.0",
	url: "https://creativecommons.org/licenses/by-nc-sa/4.0/",
};

export const expressiveCodeConfig: ExpressiveCodeConfig = {
	theme: "github-dark",
};
