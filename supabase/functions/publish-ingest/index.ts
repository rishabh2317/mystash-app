import {forwardPublication} from '../_shared/forwardPublication.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.8';
import { EMAIL_NOT_VERIFIED, isAuthEmailVerified } from '../_shared/emailVerification.ts';

/** @deprecated The Expo app uses the Node backend `POST /publish` instead. Kept for legacy or non-app callers. */

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, idempotency-key',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing authorization' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: userErr,
    } = await userClient.auth.getUser();
    if (userErr || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (!isAuthEmailVerified(user)) {
      return new Response(
        JSON.stringify({ error: 'Confirm your email to continue.', code: EMAIL_NOT_VERIFIED }),
        {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        },
      );
    }

    const upstream=await forwardPublication(Deno.env.get('MYSTASH_PUBLICATION_API_ORIGIN'),
      await req.json(),authHeader,req.headers.get('Idempotency-Key'));
    return new Response(upstream.body,{status:upstream.status,headers:{...corsHeaders,
      'Content-Type':'application/json','Cache-Control':'private, no-store'}});
  } catch {
    return new Response(JSON.stringify({error:'Publication unavailable'}),{status:503,
      headers:{...corsHeaders,'Content-Type':'application/json','Cache-Control':'private, no-store'}});
  }
});
