import { MaterialSymbol } from './MaterialSymbol';

const features = [
  {
    icon: 'grid_view',
    title: 'Layouts for Every Page',
    description:
      'Contributors pick a layout for their photos and words. You can change the order and layout of any page before you download.',
  },
  {
    icon: 'groups',
    title: 'No Contributor Limit',
    description:
      'Invite five people or the whole office. Everyone uses the same link and adds their own pages.',
  },
  {
    icon: 'photo_camera',
    title: 'Photo Booth',
    description:
      'Put a QR code on the table and guests can take a photo, pick a frame or filter, and add it straight to the book.',
  },
  {
    icon: 'lock',
    title: 'Shared by Link',
    description:
      'Only you can open the finished book from your account. There are no adverts, and we do not sell your data.',
  },
];

export function StitchFeaturesSection() {
  return (
    <section className="w-full px-6 sm:px-10 lg:px-16 xl:px-20 py-16 md:py-20 lg:py-24" id="features">
      <div className="max-w-7xl mx-auto flex flex-col gap-10 lg:gap-12">
        <div className="flex flex-col items-center text-center gap-1.5 max-w-2xl mx-auto">
          <span className="font-label-eyebrow uppercase text-[var(--color-secondary)] tracking-widest">BUILT FOR MEANINGFUL TRIBUTES</span>
          <h2 className="font-headline-lg text-[var(--color-on-surface)]">Everything You Need to Make the Book</h2>
          <p className="font-body-md text-[var(--color-on-surface-variant)]">
            Collect photos and messages from everyone, then arrange them into one book.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-10">
          {features.map((feature) => (
            <div
              key={feature.title}
              className="bg-[var(--color-surface-container-low)] rounded-xl p-6 md:p-8 flex flex-col gap-4 hover:translate-y-[-2px] transition-transform"
            >
              <div className="w-12 h-12 rounded-lg bg-[var(--color-surface)] flex items-center justify-center text-[var(--color-primary)] shadow-sm">
                <MaterialSymbol name={feature.icon} className="text-[26px]" />
              </div>
              <div>
                <h3 className="font-headline-sm text-[var(--color-on-surface)] mb-2">{feature.title}</h3>
                <p className="font-body-md text-[var(--color-on-surface-variant)]">{feature.description}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
