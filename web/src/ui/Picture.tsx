import { useQuery } from '@tanstack/react-query'
import { native, picture } from '@/lib/native'

/** A field photo or signature. A browser sends its cookie by itself; the app has to fetch it with its own sign-in. */
export function Picture({ name, ...p }: { name: string; alt: string; className?: string }) {
  const path = `/api/files/${name}`, q = useQuery({ queryKey: ['picture', name], queryFn: () => picture(path), enabled: native, staleTime: Infinity })
  return native && !q.data ? <span className={`block bg-sunk ${p.className}`} role="img" aria-label={p.alt} /> : <img src={native ? q.data : path} {...p} />
}
