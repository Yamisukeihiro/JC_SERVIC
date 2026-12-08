export const BUSINESS = {
  name: 'JC Services',
  slogan: 'Vos plateformes, votre univers.',
  whatsappNumber: '22660084067',
  whatsappDisplay: '+226 60 08 40 67',
  siteUrl: 'https://jcservic.vercel.app/',
  managerUrl: 'https://jcservic-git-preview-manager-v1-black-clover4.vercel.app/manager/',
  currency: 'XOF',
  logoPath: '/brands/jc-services.webp' as string | null,
} as const;
export const whatsappUrl = (message: string): string =>
  `https://wa.me/${BUSINESS.whatsappNumber}?text=${encodeURIComponent(message)}`;
