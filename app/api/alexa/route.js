import { SkillRequestSignatureVerifier, TimestampVerifier } from 'ask-sdk-express-adapter';
import skill from '../../../lib/skill';

export const runtime = 'nodejs';
export const maxDuration = 30;

export async function POST(req) {
  const body = await req.text();
  const headers = {};
  req.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });

  // A Amazon exige validar a assinatura e o horario de toda requisicao.
  try {
    await new SkillRequestSignatureVerifier().verify(body, headers);
    await new TimestampVerifier().verify(body);
  } catch (e) {
    console.error('Requisicao rejeitada:', e.message);
    return new Response('Invalid request', { status: 400 });
  }

  const response = await skill.invoke(JSON.parse(body));
  return Response.json(response);
}
