import React, {useState} from 'react';
import {Image, type ImageProps} from 'expo-image';
import {photoSources, usablePhoto} from '@/src/ui/productPhoto';

type Props = Pick<ImageProps, 'style' | 'contentFit' | 'transition' | 'cachePolicy' | 'accessibilityLabel' | 'accessible'> & {
  uri: string | null;
  gallery?: readonly string[];
  identity: string;
  fallback?: React.ReactNode;
  badge?: React.ReactNode;
};

// Remount on identity or URL changes so a recycled tile cannot inherit a late failure.
export function ProductPhoto({uri, gallery, identity, ...props}: Props) {
  const sources = photoSources(uri, gallery);
  return <PhotoAttempt key={JSON.stringify([identity,...sources])} sources={sources} {...props}/>;
}

function PhotoAttempt({sources, fallback, badge, ...props}: Omit<Props,'uri'|'gallery'|'identity'> & {sources:string[]}) {
  const [index, setIndex] = useState(0);
  const uri = sources[index];
  if (!uri) return <>{fallback}</>;
  const fail = () => setIndex(current => current === index ? current + 1 : current);
  return <>
    <Image key={uri} cachePolicy="memory-disk" {...props} source={{uri}} recyclingKey={uri}
      onLoad={event => { if (!usablePhoto(event.source)) fail(); }} onError={fail}/>
    {badge}
  </>;
}
