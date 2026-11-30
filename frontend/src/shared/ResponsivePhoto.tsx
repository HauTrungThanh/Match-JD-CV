import home960 from '../assets/photos/home-interview-960.webp'
import home1920 from '../assets/photos/home-interview-1920.webp'
import home3200 from '../assets/photos/home-interview-3200.webp'
import home4000 from '../assets/photos/home-interview-4000.webp'
import homeMobile720 from '../assets/photos/home-interview-mobile-720.webp'
import homeMobile1080 from '../assets/photos/home-interview-mobile-1080.webp'
import homeMobile1440 from '../assets/photos/home-interview-mobile-1440.webp'
import office720 from '../assets/photos/office-team-720.webp'
import office1280 from '../assets/photos/office-team-1280.webp'
import office1920 from '../assets/photos/office-team-1920.webp'
import office3200 from '../assets/photos/office-team-3200.webp'
import office4000 from '../assets/photos/office-team-4000.webp'
import jobs960 from '../assets/photos/jobs-workplace-960.webp'
import jobs1920 from '../assets/photos/jobs-workplace-1920.webp'
import jobs3200 from '../assets/photos/jobs-workplace-3200.webp'
import jobs4000 from '../assets/photos/jobs-workplace-4000.webp'
import companies960 from '../assets/photos/companies-team-960.webp'
import companies1600 from '../assets/photos/companies-team-1600.webp'
import companies3200 from '../assets/photos/companies-team-3200.webp'

const photos = {
  home: { src: home1920, width: 4000, height: 2667,
    srcSet: `${home960} 960w, ${home1920} 1920w, ${home3200} 3200w, ${home4000} 4000w` },
  office: { src: office1920, width: 4004, height: 6000,
    srcSet: `${office720} 720w, ${office1280} 1280w, ${office1920} 1920w, ${office3200} 3200w, ${office4000} 4000w` },
  jobs: { src: jobs1920, width: 4000, height: 2667,
    srcSet: `${jobs960} 960w, ${jobs1920} 1920w, ${jobs3200} 3200w, ${jobs4000} 4000w` },
  companies: { src: companies1600, width: 3200, height: 2133,
    srcSet: `${companies960} 960w, ${companies1600} 1600w, ${companies3200} 3200w` },
}

export function ResponsivePhoto({ photo, alt = '', className, sizes = '100vw' }: {
  photo: keyof typeof photos
  alt?: string
  className?: string
  sizes?: string
}) {
  const image = photos[photo]
  return <picture className="responsive-photo">
    {photo === 'home' && <source media="(max-width: 760px)" type="image/webp" sizes="100vw"
      srcSet={`${homeMobile720} 720w, ${homeMobile1080} 1080w, ${homeMobile1440} 1440w`} />}
    <img {...image} alt={alt} sizes={sizes} className={className}
      fetchPriority="high" decoding="async" />
  </picture>
}
