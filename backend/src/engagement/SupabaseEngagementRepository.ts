import type { FollowingCursor } from './followingPage';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { EngagementRepository } from './EngagementRepository';
import type {
  CounterName,
  CounterProjection,
  EdgeType,
  InteractionFact,
  PrivacyClass,
  RecordFactInput,
  RelationshipEdge,
} from './domain/types';

type Row = Record<string, unknown>;

export function mapFact(row: Row): InteractionFact {
  return {
    id: String(row.id),
    eventId: String(row.event_id),
    interactionType: row.interaction_type as InteractionFact['interactionType'],
    objectType: row.object_type as InteractionFact['objectType'],
    objectId: String(row.object_id),
    actorUserId: (row.actor_user_id as string) ?? null,
    anonymousId: (row.anonymous_id as string) ?? null,
    privacyClass: (row.privacy_class as PrivacyClass) ?? 'private',
    collectionId: (row.collection_id as string) ?? null,
    collectionProductTagId: (row.collection_product_tag_id as string) ?? null,
    catalogProductId: (row.catalog_product_id as string) ?? null,
    creatorId: (row.creator_id as string) ?? null,
    sessionId: (row.session_id as string) ?? null,
    surface: (row.surface as string) ?? null,
    compensatingForEventId: (row.compensating_for_event_id as string) ?? null,
    metadata: (row.metadata as Record<string, unknown>) ?? {},
    occurredAt: String(row.occurred_at),
    createdAt: String(row.created_at),
  };
}

export function mapEdge(row: Row): RelationshipEdge {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    edgeType: row.edge_type as EdgeType,
    objectType: row.object_type as RelationshipEdge['objectType'],
    objectId: String(row.object_id),
    state: row.state as RelationshipEdge['state'],
    sourceEventId: (row.source_event_id as string) ?? null,
    privacyClass: (row.privacy_class as PrivacyClass) ?? 'private',
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapCounter(row: Row): CounterProjection {
  return {
    objectType: row.object_type as CounterProjection['objectType'],
    objectId: String(row.object_id),
    counterName: row.counter_name as CounterName,
    value: Number(row.value) || 0,
    updatedAt: String(row.updated_at),
  };
}

export class SupabaseEngagementRepository implements EngagementRepository {
  constructor(private readonly admin: SupabaseClient) {}

  async insertFact(
    input: RecordFactInput,
  ): Promise<{ fact: InteractionFact; inserted: boolean }> {
    const existing = await this.getFactByEventId(input.eventId);
    if (existing) return { fact: existing, inserted: false };

    const { data, error } = await this.admin
      .from('engagement_interaction_facts')
      .insert({
        event_id: input.eventId,
        interaction_type: input.interactionType,
        object_type: input.objectType,
        object_id: input.objectId,
        actor_user_id: input.actorUserId ?? null,
        anonymous_id: input.anonymousId ?? null,
        privacy_class: input.privacyClass ?? (input.actorUserId ? 'private' : 'anonymous'),
        collection_id: input.collectionId ?? null,
        collection_product_tag_id: input.collectionProductTagId ?? null,
        catalog_product_id: input.catalogProductId ?? null,
        creator_id: input.creatorId ?? null,
        session_id: input.sessionId ?? null,
        surface: input.surface ?? null,
        compensating_for_event_id: input.compensatingForEventId ?? null,
        metadata: input.metadata ?? {},
        occurred_at: input.occurredAt ?? new Date().toISOString(),
      })
      .select('*')
      .single();

    if (error) {
      // Race: unique violation → fetch existing
      if (error.code === '23505') {
        const again = await this.getFactByEventId(input.eventId);
        if (again) return { fact: again, inserted: false };
      }
      throw new Error(error.message);
    }
    return { fact: mapFact(data as Row), inserted: true };
  }

  async getFactByEventId(eventId: string): Promise<InteractionFact | null> {
    const { data, error } = await this.admin
      .from('engagement_interaction_facts')
      .select('*')
      .eq('event_id', eventId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapFact(data as Row) : null;
  }

  async upsertActiveEdge(input: {
    userId: string;
    edgeType: EdgeType;
    objectType: 'creator' | 'collection' | 'reel' | 'catalog_product';
    objectId: string;
    sourceEventId?: string | null;
    privacyClass?: PrivacyClass;
  }): Promise<RelationshipEdge> {
    const existing = await this.getActiveEdge(input);
    if (existing) {
      const { data, error } = await this.admin
        .from('engagement_relationship_edges')
        .update({
          source_event_id: input.sourceEventId ?? existing.sourceEventId,
          privacy_class: input.privacyClass ?? existing.privacyClass,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existing.id)
        .select('*')
        .single();
      if (error || !data) throw new Error(error?.message ?? 'edge update failed');
      return mapEdge(data as Row);
    }

    // Reactivate removed edge if present
    const { data: removed } = await this.admin
      .from('engagement_relationship_edges')
      .select('*')
      .eq('user_id', input.userId)
      .eq('edge_type', input.edgeType)
      .eq('object_type', input.objectType)
      .eq('object_id', input.objectId)
      .eq('state', 'REMOVED')
      .maybeSingle();

    if (removed) {
      const { data, error } = await this.admin
        .from('engagement_relationship_edges')
        .update({
          state: 'ACTIVE',
          source_event_id: input.sourceEventId ?? null,
          privacy_class: input.privacyClass ?? 'private',
          updated_at: new Date().toISOString(),
        })
        .eq('id', (removed as Row).id)
        .select('*')
        .single();
      if (error || !data) throw new Error(error?.message ?? 'edge reactivate failed');
      return mapEdge(data as Row);
    }

    const { data, error } = await this.admin
      .from('engagement_relationship_edges')
      .insert({
        user_id: input.userId,
        edge_type: input.edgeType,
        object_type: input.objectType,
        object_id: input.objectId,
        state: 'ACTIVE',
        source_event_id: input.sourceEventId ?? null,
        privacy_class: input.privacyClass ?? 'private',
      })
      .select('*')
      .single();
    if (error?.code === '23505') {
      const concurrent = await this.getActiveEdge(input);
      if (concurrent) return concurrent;
    }
    if (error || !data) throw new Error(error?.message ?? 'edge insert failed');
    return mapEdge(data as Row);
  }

  async removeEdge(input: {
    userId: string;
    edgeType: EdgeType;
    objectType: 'creator' | 'collection' | 'reel' | 'catalog_product';
    objectId: string;
  }): Promise<RelationshipEdge | null> {
    const existing = await this.getActiveEdge(input);
    if (!existing) return null;
    const { data, error } = await this.admin
      .from('engagement_relationship_edges')
      .update({ state: 'REMOVED', updated_at: new Date().toISOString() })
      .eq('id', existing.id)
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message ?? 'edge remove failed');
    return mapEdge(data as Row);
  }

  async getActiveEdge(input: {
    userId: string;
    edgeType: EdgeType;
    objectType: 'creator' | 'collection' | 'reel' | 'catalog_product';
    objectId: string;
  }): Promise<RelationshipEdge | null> {
    const { data, error } = await this.admin
      .from('engagement_relationship_edges')
      .select('*')
      .eq('user_id', input.userId)
      .eq('edge_type', input.edgeType)
      .eq('object_type', input.objectType)
      .eq('object_id', input.objectId)
      .eq('state', 'ACTIVE')
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapEdge(data as Row) : null;
  }

  async listActiveEdges(input: {
    userId: string;
    edgeType: EdgeType;
    limit?: number;
    before?: FollowingCursor;
    collectionIds?: string[];
  }): Promise<RelationshipEdge[]> {
    const query = this.admin
      .from('engagement_relationship_edges')
      .select('*')
      .eq('user_id', input.userId)
      .eq('edge_type', input.edgeType)
      .eq('state', 'ACTIVE')
      .order('updated_at', { ascending: false });
    if (input.edgeType === 'SAVE') query.eq('object_type', 'collection');
    if (input.collectionIds) query.in('object_id', input.collectionIds);
    if (input.edgeType === 'FOLLOW' || input.edgeType === 'SAVE') {
      query.order('id', { ascending: false });
      if (input.before) {
        const {updatedAt, id} = input.before;
        query.or(`updated_at.lt.${updatedAt},and(updated_at.eq.${updatedAt},id.lt.${id})`);
      }
    }
    const {data,error} = await query.limit(input.limit ?? 100);
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => mapEdge(r as Row));
  }

  async countActiveEdges(input: {
    edgeType: EdgeType;
    objectType: 'creator' | 'collection' | 'reel' | 'catalog_product';
    objectId: string;
  }): Promise<number> {
    const { count, error } = await this.admin
      .from('engagement_relationship_edges')
      .select('id', { count: 'exact', head: true })
      .eq('edge_type', input.edgeType)
      .eq('object_type', input.objectType)
      .eq('object_id', input.objectId)
      .eq('state', 'ACTIVE');
    if (error) throw new Error(error.message);
    return count ?? 0;
  }

  async incrementCounter(input: {
    objectType: string;
    objectId: string;
    counterName: CounterName;
    delta?: number;
  }): Promise<CounterProjection> {
    const { data, error } = await this.admin.rpc('engagement_increment_counter', {
      p_object_type: input.objectType,
      p_object_id: input.objectId,
      p_counter_name: input.counterName,
      p_delta: input.delta ?? 1,
    });
    if (error || !data) throw new Error(error?.message ?? 'counter increment failed');
    return mapCounter(data as Row);
  }

  async getCounter(input: {
    objectType: string;
    objectId: string;
    counterName: CounterName;
  }): Promise<CounterProjection | null> {
    const { data, error } = await this.admin
      .from('engagement_counter_projections')
      .select('*')
      .eq('object_type', input.objectType)
      .eq('object_id', input.objectId)
      .eq('counter_name', input.counterName)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapCounter(data as Row) : null;
  }
}
