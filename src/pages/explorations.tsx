import GamePage from '~/components/GamePage'
import SocialMetadata from '~/components/SocialMetadata'
import { getSocialPageProps, type SocialPageProps } from '~/server/social/preview-metadata'

export const getServerSideProps = getSocialPageProps

// Keep the shared local preview URL on the selected direction.
export default function Explorations({ social, houseUrl }: SocialPageProps) {
  return <><SocialMetadata social={social} /><GamePage houseUrl={houseUrl} /></>
}
