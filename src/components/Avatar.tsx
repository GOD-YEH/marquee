import { userImage, type PublicUser } from '../api/jellyfin';
import { imageWidth } from './Card';
import Img from './Img';

/** Someone's picture on the server, or their first letter. `size` is how wide it's drawn. */
export default function Avatar({ server, user, size = 84, busy = false }: { server: string; user: PublicUser; size?: number; busy?: boolean }) {
  return (
    <span className="avatar" aria-hidden="true">
      <Img art={userImage(server, user, imageWidth(size))} alt="" fallback={user.Name.slice(0, 1).toUpperCase()} />
      {busy && <span className="spinner" />}
    </span>
  );
}
