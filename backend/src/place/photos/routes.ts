import { randomUUID } from 'node:crypto';
import { withOperation } from '../../finops/meter';
import type { Request, Response } from 'express';
import { sendAuthError } from '../../auth/requireAuth';
import { uuid } from '../../user-import/share/contracts';
import type { PlacePhotoService } from './PlacePhotoService';

export function createPlacePhotoHandler(deps: {
  authenticate(req: Request): Promise<{userId:string} | null>;
  service: Pick<PlacePhotoService,'read'>;
  leadService?: Pick<PlacePhotoService,'read'>;
}) {
  return async (req: Request,res: Response): Promise<void> => {
    res.setHeader('Cache-Control','private, no-store, max-age=0');
    res.setHeader('Vary','Authorization');
    try {
      const auth = await deps.authenticate(req);
      if (!auth) { res.status(401).json({error:'authentication_required'}); return; }
      const id = req.params.placeId, width = req.query.width ?? '640', importId = req.query.importId, kind = req.query.kind, googleOnly=req.query.fallback;
      if (!uuid.test(String(id))) { res.status(404).json({error:'place_not_found'}); return; }
      if (googleOnly!==undefined && googleOnly!=='google' || kind !== undefined && kind !== 'lead' || typeof width !== 'string' || !['128','256','640'].includes(width) || importId !== undefined && (typeof importId !== 'string' || !uuid.test(importId))) {
        res.status(400).json({error:'invalid_photo_request'}); return;
      }
      const service = kind === 'lead' ? deps.leadService : deps.service;
      const result = service && await withOperation({id:randomUUID(),kind:'presentation',action:'place_photo',userId:auth.userId}, () => service.read(auth.userId,id,Number(width),importId as string | undefined,req.method==='POST'));
      if (!result) { res.status(404).json({error:'place_not_found'}); return; }
      // Earlier clients cannot render file-level attribution for reusable public images.
      if (req.method!=='POST' && req.query.publicImages!=='1' && result.image) {
        res.json({image:null}); return;
      }
      res.json(result);
    } catch (error) {
      if (sendAuthError(res,error)) return;
      // No upstream response, credential, photo reference or URL enters logs/errors.
      res.status(503).json({error:'place_photo_unavailable'});
    }
  };
}
