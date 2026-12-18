
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "activity": {
                  Row: {
                    "actor_id": string | null,"actor_kind": string,"created_at": string,"field": string | null,"id": number,"kind": Database["public"]['Enums']["activity_kind"],"metadata": NonNullable<Json>,"new_value": Json | null,"old_value": Json | null,"organization_id": string,"ticket_id": string | null,"ticket_key": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"actor_kind": string,"created_at"?: string,"field"?: string | null,"id"?: never,"kind": Database["public"]['Enums']["activity_kind"],"metadata"?: NonNullable<Json>,"new_value"?: Json | null,"old_value"?: Json | null,"organization_id": string,"ticket_id"?: string | null,"ticket_key": string
                  }
                  Update: {
                    "actor_id"?: string | null,"actor_kind"?: string,"created_at"?: string,"field"?: string | null,"id"?: never,"kind"?: Database["public"]['Enums']["activity_kind"],"metadata"?: NonNullable<Json>,"new_value"?: Json | null,"old_value"?: Json | null,"organization_id"?: string,"ticket_id"?: string | null,"ticket_key"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "activity_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "activity_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "activity_organization_id_ticket_id_fkey"
      columns: ["organization_id","ticket_id"]
isOneToOne: false
      referencedRelation: "ticket_cards"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "activity_organization_id_ticket_id_fkey"
      columns: ["organization_id","ticket_id"]
isOneToOne: false
      referencedRelation: "tickets"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"api_tokens": {
                  Row: {
                    "created_at": string,"created_by": string | null,"expires_at": string | null,"id": string,"last_used_at": string | null,"name": string,"organization_id": string,"prefix": string,"revoked_at": string | null,"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"expires_at"?: string | null,"id"?: string,"last_used_at"?: string | null,"name": string,"organization_id": string,"prefix": string,"revoked_at"?: string | null,"token_hash": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"expires_at"?: string | null,"id"?: string,"last_used_at"?: string | null,"name"?: string,"organization_id"?: string,"prefix"?: string,"revoked_at"?: string | null,"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "api_tokens_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "api_tokens_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"attachments": {
                  Row: {
                    "created_at": string,"file_name": string,"id": string,"mime_type": string,"organization_id": string,"size_bytes": number,"storage_path": string,"ticket_id": string,"uploaded_by": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"file_name": string,"id"?: string,"mime_type": string,"organization_id": string,"size_bytes": number,"storage_path": string,"ticket_id": string,"uploaded_by": string
                  }
                  Update: {
                    "created_at"?: string,"file_name"?: string,"id"?: string,"mime_type"?: string,"organization_id"?: string,"size_bytes"?: number,"storage_path"?: string,"ticket_id"?: string,"uploaded_by"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "attachments_organization_id_ticket_id_fkey"
      columns: ["organization_id","ticket_id"]
isOneToOne: false
      referencedRelation: "ticket_cards"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "attachments_organization_id_ticket_id_fkey"
      columns: ["organization_id","ticket_id"]
isOneToOne: false
      referencedRelation: "tickets"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "attachments_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    }
                  ]
                },"comments": {
                  Row: {
                    "author_id": string,"body": string,"created_at": string,"delivery_id": string | null,"edited_at": string | null,"id": string,"kind": Database["public"]['Enums']["comment_kind"],"metadata": NonNullable<Json>,"organization_id": string,"system_kind": string | null,"ticket_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id": string,"body": string,"created_at"?: string,"delivery_id"?: string | null,"edited_at"?: string | null,"id"?: string,"kind"?: Database["public"]['Enums']["comment_kind"],"metadata"?: NonNullable<Json>,"organization_id": string,"system_kind"?: string | null,"ticket_id": string,"updated_at"?: string
                  }
                  Update: {
                    "author_id"?: string,"body"?: string,"created_at"?: string,"delivery_id"?: string | null,"edited_at"?: string | null,"id"?: string,"kind"?: Database["public"]['Enums']["comment_kind"],"metadata"?: NonNullable<Json>,"organization_id"?: string,"system_kind"?: string | null,"ticket_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "comments_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "comments_delivery_fk"
      columns: ["organization_id","delivery_id"]
isOneToOne: false
      referencedRelation: "integration_deliveries"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "comments_organization_id_ticket_id_fkey"
      columns: ["organization_id","ticket_id"]
isOneToOne: false
      referencedRelation: "ticket_cards"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "comments_organization_id_ticket_id_fkey"
      columns: ["organization_id","ticket_id"]
isOneToOne: false
      referencedRelation: "tickets"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"error_events": {
                  Row: {
                    "breadcrumbs": Json | null,"contexts": Json | null,"created_at": string,"delivery_id": string | null,"enriched_raw": Json | null,"enrichment_error": string | null,"enrichment_status": Database["public"]['Enums']["enrichment_status"],"environment": string | null,"error_type": string | null,"extra": Json | null,"group_id": string,"id": string,"integration_id": string,"level": Database["public"]['Enums']["error_level"] | null,"message": string | null,"occurred_at": string | null,"occurrences": number,"organization_id": string,"platform": string | null,"raw_fragment": Json | null,"release": string | null,"request": Json | null,"server_name": string | null,"service": string | null,"source_event_id": string | null,"source_url": string | null,"stack_frames": Json | null,"stack_raw": string | null,"tags": Json | null,"title": string | null,"user_context": Json | null
                  }
                  ComputedFields: never
                  Insert: {
                    "breadcrumbs"?: Json | null,"contexts"?: Json | null,"created_at"?: string,"delivery_id"?: string | null,"enriched_raw"?: Json | null,"enrichment_error"?: string | null,"enrichment_status"?: Database["public"]['Enums']["enrichment_status"],"environment"?: string | null,"error_type"?: string | null,"extra"?: Json | null,"group_id": string,"id"?: string,"integration_id": string,"level"?: Database["public"]['Enums']["error_level"] | null,"message"?: string | null,"occurred_at"?: string | null,"occurrences"?: number,"organization_id": string,"platform"?: string | null,"raw_fragment"?: Json | null,"release"?: string | null,"request"?: Json | null,"server_name"?: string | null,"service"?: string | null,"source_event_id"?: string | null,"source_url"?: string | null,"stack_frames"?: Json | null,"stack_raw"?: string | null,"tags"?: Json | null,"title"?: string | null,"user_context"?: Json | null
                  }
                  Update: {
                    "breadcrumbs"?: Json | null,"contexts"?: Json | null,"created_at"?: string,"delivery_id"?: string | null,"enriched_raw"?: Json | null,"enrichment_error"?: string | null,"enrichment_status"?: Database["public"]['Enums']["enrichment_status"],"environment"?: string | null,"error_type"?: string | null,"extra"?: Json | null,"group_id"?: string,"id"?: string,"integration_id"?: string,"level"?: Database["public"]['Enums']["error_level"] | null,"message"?: string | null,"occurred_at"?: string | null,"occurrences"?: number,"organization_id"?: string,"platform"?: string | null,"raw_fragment"?: Json | null,"release"?: string | null,"request"?: Json | null,"server_name"?: string | null,"service"?: string | null,"source_event_id"?: string | null,"source_url"?: string | null,"stack_frames"?: Json | null,"stack_raw"?: string | null,"tags"?: Json | null,"title"?: string | null,"user_context"?: Json | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "error_events_organization_id_delivery_id_fkey"
      columns: ["organization_id","delivery_id"]
isOneToOne: false
      referencedRelation: "integration_deliveries"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "error_events_organization_id_group_id_fkey"
      columns: ["organization_id","group_id"]
isOneToOne: false
      referencedRelation: "error_groups"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "error_events_organization_id_integration_id_fkey"
      columns: ["organization_id","integration_id"]
isOneToOne: false
      referencedRelation: "integrations"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"error_groups": {
                  Row: {
                    "count_at_last_comment": number,"created_at": string,"environment": string | null,"external_id": string | null,"fingerprint": string,"first_seen": string,"id": string,"integration_id": string,"last_comment_at": string | null,"last_event_id": string | null,"last_seen": string,"level": Database["public"]['Enums']["error_level"],"occurrence_count": number,"organization_id": string,"release": string | null,"service": string | null,"source": Database["public"]['Enums']["ticket_source"],"source_url": string | null,"ticket_id": string | null,"title": string,"updated_at": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "count_at_last_comment"?: number,"created_at"?: string,"environment"?: string | null,"external_id"?: string | null,"fingerprint": string,"first_seen": string,"id"?: string,"integration_id": string,"last_comment_at"?: string | null,"last_event_id"?: string | null,"last_seen": string,"level": Database["public"]['Enums']["error_level"],"occurrence_count"?: number,"organization_id": string,"release"?: string | null,"service"?: string | null,"source": Database["public"]['Enums']["ticket_source"],"source_url"?: string | null,"ticket_id"?: string | null,"title": string,"updated_at"?: string,"version"?: number
                  }
                  Update: {
                    "count_at_last_comment"?: number,"created_at"?: string,"environment"?: string | null,"external_id"?: string | null,"fingerprint"?: string,"first_seen"?: string,"id"?: string,"integration_id"?: string,"last_comment_at"?: string | null,"last_event_id"?: string | null,"last_seen"?: string,"level"?: Database["public"]['Enums']["error_level"],"occurrence_count"?: number,"organization_id"?: string,"release"?: string | null,"service"?: string | null,"source"?: Database["public"]['Enums']["ticket_source"],"source_url"?: string | null,"ticket_id"?: string | null,"title"?: string,"updated_at"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "error_groups_organization_id_integration_id_fkey"
      columns: ["organization_id","integration_id"]
isOneToOne: false
      referencedRelation: "integrations"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "error_groups_organization_id_ticket_id_fkey"
      columns: ["organization_id","ticket_id"]
isOneToOne: false
      referencedRelation: "ticket_cards"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "error_groups_organization_id_ticket_id_fkey"
      columns: ["organization_id","ticket_id"]
isOneToOne: false
      referencedRelation: "tickets"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"integration_deliveries": {
                  Row: {
                    "attempts": number,"delivery_key": string,"id": string,"integration_id": string,"last_error": string | null,"organization_id": string,"processed_at": string | null,"raw_body": Json | null,"raw_text": string | null,"received_at": string,"request_headers": NonNullable<Json>,"status": Database["public"]['Enums']["delivery_status"],"status_reason": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"delivery_key": string,"id"?: string,"integration_id": string,"last_error"?: string | null,"organization_id": string,"processed_at"?: string | null,"raw_body"?: Json | null,"raw_text"?: string | null,"received_at"?: string,"request_headers"?: NonNullable<Json>,"status"?: Database["public"]['Enums']["delivery_status"],"status_reason"?: string | null
                  }
                  Update: {
                    "attempts"?: number,"delivery_key"?: string,"id"?: string,"integration_id"?: string,"last_error"?: string | null,"organization_id"?: string,"processed_at"?: string | null,"raw_body"?: Json | null,"raw_text"?: string | null,"received_at"?: string,"request_headers"?: NonNullable<Json>,"status"?: Database["public"]['Enums']["delivery_status"],"status_reason"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "integration_deliveries_organization_id_integration_id_fkey"
      columns: ["organization_id","integration_id"]
isOneToOne: false
      referencedRelation: "integrations"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"integration_secrets": {
                  Row: {
                    "api_token": string | null,"integration_id": string,"organization_id": string,"signing_secret": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "api_token"?: string | null,"integration_id": string,"organization_id": string,"signing_secret"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "api_token"?: string | null,"integration_id"?: string,"organization_id"?: string,"signing_secret"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "integration_secrets_integration_id_fkey"
      columns: ["integration_id"]
isOneToOne: true
      referencedRelation: "integrations"
      referencedColumns: ["id"]
    }
                  ]
                },"integrations": {
                  Row: {
                    "config": NonNullable<Json>,"created_at": string,"created_by": string | null,"default_assignee_id": string | null,"default_priority": Database["public"]['Enums']["ticket_priority"],"deleted_at": string | null,"enabled": boolean,"id": string,"name": string,"organization_id": string,"project_id": string,"type": Database["public"]['Enums']["integration_type"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "config"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"default_assignee_id"?: string | null,"default_priority"?: Database["public"]['Enums']["ticket_priority"],"deleted_at"?: string | null,"enabled"?: boolean,"id"?: string,"name": string,"organization_id": string,"project_id": string,"type": Database["public"]['Enums']["integration_type"],"updated_at"?: string
                  }
                  Update: {
                    "config"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"default_assignee_id"?: string | null,"default_priority"?: Database["public"]['Enums']["ticket_priority"],"deleted_at"?: string | null,"enabled"?: boolean,"id"?: string,"name"?: string,"organization_id"?: string,"project_id"?: string,"type"?: Database["public"]['Enums']["integration_type"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "integrations_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "integrations_default_assignee_id_fkey"
      columns: ["default_assignee_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "integrations_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "integrations_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"invitations": {
                  Row: {
                    "accepted_at": string | null,"accepted_by": string | null,"created_at": string,"email": string,"expires_at": string,"id": string,"invited_by": string | null,"organization_id": string,"revoked_at": string | null,"role": Database["public"]['Enums']["org_role"],"token": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"created_at"?: string,"email": string,"expires_at"?: string,"id"?: string,"invited_by"?: string | null,"organization_id": string,"revoked_at"?: string | null,"role": Database["public"]['Enums']["org_role"],"token": string
                  }
                  Update: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"created_at"?: string,"email"?: string,"expires_at"?: string,"id"?: string,"invited_by"?: string | null,"organization_id"?: string,"revoked_at"?: string | null,"role"?: Database["public"]['Enums']["org_role"],"token"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invitations_accepted_by_fkey"
      columns: ["accepted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_invited_by_fkey"
      columns: ["invited_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"labels": {
                  Row: {
                    "color": string | null,"created_at": string,"id": string,"name": string,"organization_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "color"?: string | null,"created_at"?: string,"id"?: string,"name": string,"organization_id": string,"updated_at"?: string
                  }
                  Update: {
                    "color"?: string | null,"created_at"?: string,"id"?: string,"name"?: string,"organization_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "labels_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"notifications": {
                  Row: {
                    "actor_id": string | null,"actor_kind": string,"actor_name": string | null,"created_at": string,"data": NonNullable<Json>,"id": number,"kind": Database["public"]['Enums']["notification_kind"],"organization_id": string,"read_at": string | null,"recipient_id": string,"ticket_id": string,"ticket_key": string,"ticket_title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"actor_kind": string,"actor_name"?: string | null,"created_at"?: string,"data"?: NonNullable<Json>,"id"?: never,"kind": Database["public"]['Enums']["notification_kind"],"organization_id": string,"read_at"?: string | null,"recipient_id": string,"ticket_id": string,"ticket_key": string,"ticket_title": string
                  }
                  Update: {
                    "actor_id"?: string | null,"actor_kind"?: string,"actor_name"?: string | null,"created_at"?: string,"data"?: NonNullable<Json>,"id"?: never,"kind"?: Database["public"]['Enums']["notification_kind"],"organization_id"?: string,"read_at"?: string | null,"recipient_id"?: string,"ticket_id"?: string,"ticket_key"?: string,"ticket_title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_organization_id_recipient_id_fkey"
      columns: ["organization_id","recipient_id"]
isOneToOne: false
      referencedRelation: "organization_members"
      referencedColumns: ["organization_id","user_id"]
    },{
      foreignKeyName: "notifications_organization_id_ticket_id_fkey"
      columns: ["organization_id","ticket_id"]
isOneToOne: false
      referencedRelation: "ticket_cards"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "notifications_organization_id_ticket_id_fkey"
      columns: ["organization_id","ticket_id"]
isOneToOne: false
      referencedRelation: "tickets"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"organization_members": {
                  Row: {
                    "created_at": string,"organization_id": string,"role": Database["public"]['Enums']["org_role"],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"organization_id": string,"role"?: Database["public"]['Enums']["org_role"],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"organization_id"?: string,"role"?: Database["public"]['Enums']["org_role"],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "organization_members_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "organization_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"organizations": {
                  Row: {
                    "created_at": string,"created_by": string | null,"default_locale": string,"id": string,"name": string,"slug": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"default_locale"?: string,"id"?: string,"name": string,"slug": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"default_locale"?: string,"id"?: string,"name"?: string,"slug"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "organizations_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"principals": {
                  Row: {
                    "created_at": string,"display_name": string,"id": string,"kind": Database["public"]['Enums']["principal_kind"],"organization_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"display_name": string,"id": string,"kind": Database["public"]['Enums']["principal_kind"],"organization_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"display_name"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["principal_kind"],"organization_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "principals_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "avatar_url": string | null,"created_at": string,"display_name": string,"email": string,"id": string,"locale": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar_url"?: string | null,"created_at"?: string,"display_name": string,"email": string,"id": string,"locale"?: string,"updated_at"?: string
                  }
                  Update: {
                    "avatar_url"?: string | null,"created_at"?: string,"display_name"?: string,"email"?: string,"id"?: string,"locale"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"project_status_transitions": {
                  Row: {
                    "created_at": string,"from_status_id": string,"organization_id": string,"project_id": string,"to_status_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"from_status_id": string,"organization_id": string,"project_id": string,"to_status_id": string
                  }
                  Update: {
                    "created_at"?: string,"from_status_id"?: string,"organization_id"?: string,"project_id"?: string,"to_status_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_status_transitions_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "project_status_transitions_project_id_from_status_id_fkey"
      columns: ["project_id","from_status_id"]
isOneToOne: false
      referencedRelation: "project_statuses"
      referencedColumns: ["project_id","id"]
    },{
      foreignKeyName: "project_status_transitions_project_id_to_status_id_fkey"
      columns: ["project_id","to_status_id"]
isOneToOne: false
      referencedRelation: "project_statuses"
      referencedColumns: ["project_id","id"]
    }
                  ]
                },"project_statuses": {
                  Row: {
                    "category": Database["public"]['Enums']["status_category"],"created_at": string,"id": string,"is_initial": boolean,"key": string,"name": string | null,"organization_id": string,"position": number,"project_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category": Database["public"]['Enums']["status_category"],"created_at"?: string,"id"?: string,"is_initial"?: boolean,"key": string,"name"?: string | null,"organization_id": string,"position": number,"project_id": string
                  }
                  Update: {
                    "category"?: Database["public"]['Enums']["status_category"],"created_at"?: string,"id"?: string,"is_initial"?: boolean,"key"?: string,"name"?: string | null,"organization_id"?: string,"position"?: number,"project_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_statuses_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"projects": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"created_by": string | null,"default_assignee_id": string | null,"description": string | null,"id": string,"key": string,"name": string,"organization_id": string,"ticket_seq": number,"updated_at": string,"workflow_mode": Database["public"]['Enums']["workflow_mode"]
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"default_assignee_id"?: string | null,"description"?: string | null,"id"?: string,"key": string,"name": string,"organization_id": string,"ticket_seq"?: number,"updated_at"?: string,"workflow_mode"?: Database["public"]['Enums']["workflow_mode"]
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"default_assignee_id"?: string | null,"description"?: string | null,"id"?: string,"key"?: string,"name"?: string,"organization_id"?: string,"ticket_seq"?: number,"updated_at"?: string,"workflow_mode"?: Database["public"]['Enums']["workflow_mode"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "projects_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "projects_default_assignee_id_fkey"
      columns: ["default_assignee_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "projects_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"ticket_labels": {
                  Row: {
                    "created_at": string,"label_id": string,"organization_id": string,"ticket_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"label_id": string,"organization_id": string,"ticket_id": string
                  }
                  Update: {
                    "created_at"?: string,"label_id"?: string,"organization_id"?: string,"ticket_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ticket_labels_organization_id_label_id_fkey"
      columns: ["organization_id","label_id"]
isOneToOne: false
      referencedRelation: "labels"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "ticket_labels_organization_id_ticket_id_fkey"
      columns: ["organization_id","ticket_id"]
isOneToOne: false
      referencedRelation: "ticket_cards"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "ticket_labels_organization_id_ticket_id_fkey"
      columns: ["organization_id","ticket_id"]
isOneToOne: false
      referencedRelation: "tickets"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"ticket_watchers": {
                  Row: {
                    "created_at": string,"organization_id": string,"ticket_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"organization_id": string,"ticket_id": string,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"organization_id"?: string,"ticket_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ticket_watchers_organization_id_ticket_id_fkey"
      columns: ["organization_id","ticket_id"]
isOneToOne: false
      referencedRelation: "ticket_cards"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "ticket_watchers_organization_id_ticket_id_fkey"
      columns: ["organization_id","ticket_id"]
isOneToOne: false
      referencedRelation: "tickets"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "ticket_watchers_organization_id_user_id_fkey"
      columns: ["organization_id","user_id"]
isOneToOne: false
      referencedRelation: "organization_members"
      referencedColumns: ["organization_id","user_id"]
    }
                  ]
                },"tickets": {
                  Row: {
                    "assignee_id": string | null,"created_at": string,"description": string | null,"due_date": string | null,"id": string,"key": string,"last_actor_id": string | null,"number": number,"organization_id": string,"parent_id": string | null,"priority": Database["public"]['Enums']["ticket_priority"],"project_id": string,"rank": string,"reporter_id": string,"search_vector": unknown,"source": Database["public"]['Enums']["ticket_source"],"status_category": Database["public"]['Enums']["status_category"],"status_id": string,"title": string,"type": Database["public"]['Enums']["ticket_type"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assignee_id"?: string | null,"created_at"?: string,"description"?: string | null,"due_date"?: string | null,"id"?: string,"key": string,"last_actor_id"?: string | null,"number": number,"organization_id": string,"parent_id"?: string | null,"priority"?: Database["public"]['Enums']["ticket_priority"],"project_id": string,"rank": string,"reporter_id": string,"search_vector"?: never,"source"?: Database["public"]['Enums']["ticket_source"],"status_category"?: Database["public"]['Enums']["status_category"],"status_id": string,"title": string,"type"?: Database["public"]['Enums']["ticket_type"],"updated_at"?: string
                  }
                  Update: {
                    "assignee_id"?: string | null,"created_at"?: string,"description"?: string | null,"due_date"?: string | null,"id"?: string,"key"?: string,"last_actor_id"?: string | null,"number"?: number,"organization_id"?: string,"parent_id"?: string | null,"priority"?: Database["public"]['Enums']["ticket_priority"],"project_id"?: string,"rank"?: string,"reporter_id"?: string,"search_vector"?: never,"source"?: Database["public"]['Enums']["ticket_source"],"status_category"?: Database["public"]['Enums']["status_category"],"status_id"?: string,"title"?: string,"type"?: Database["public"]['Enums']["ticket_type"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tickets_assignee_id_fkey"
      columns: ["assignee_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tickets_last_actor_id_fkey"
      columns: ["last_actor_id"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tickets_organization_id_parent_id_fkey"
      columns: ["organization_id","parent_id"]
isOneToOne: false
      referencedRelation: "ticket_cards"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "tickets_organization_id_parent_id_fkey"
      columns: ["organization_id","parent_id"]
isOneToOne: false
      referencedRelation: "tickets"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "tickets_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "tickets_project_id_status_id_fkey"
      columns: ["project_id","status_id"]
isOneToOne: false
      referencedRelation: "project_statuses"
      referencedColumns: ["project_id","id"]
    },{
      foreignKeyName: "tickets_reporter_id_fkey"
      columns: ["reporter_id"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "ticket_cards": {
                  Row: {
                    "assignee_avatar_url": string | null,"assignee_display_name": string | null,"assignee_id": string | null,"created_at": string,"due_date": string | null,"error_count": number | null,"id": string,"key": string,"label_ids": (string)[] | null,"labels": Json | null,"last_actor_id": string | null,"number": number,"organization_id": string,"parent_id": string | null,"parent_key": string | null,"priority": Database["public"]['Enums']["ticket_priority"],"project_id": string,"rank": string,"reporter_id": string,"search_vector": unknown,"source": Database["public"]['Enums']["ticket_source"],"status_category": Database["public"]['Enums']["status_category"],"status_id": string,"status_key": string,"title": string,"type": Database["public"]['Enums']["ticket_type"],"updated_at": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "tickets_assignee_id_fkey"
      columns: ["assignee_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tickets_last_actor_id_fkey"
      columns: ["last_actor_id"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tickets_organization_id_parent_id_fkey"
      columns: ["organization_id","parent_id"]
isOneToOne: false
      referencedRelation: "ticket_cards"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "tickets_organization_id_parent_id_fkey"
      columns: ["organization_id","parent_id"]
isOneToOne: false
      referencedRelation: "tickets"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "tickets_organization_id_project_id_fkey"
      columns: ["organization_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "tickets_project_id_status_id_fkey"
      columns: ["project_id","status_id"]
isOneToOne: false
      referencedRelation: "project_statuses"
      referencedColumns: ["project_id","id"]
    },{
      foreignKeyName: "tickets_reporter_id_fkey"
      columns: ["reporter_id"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "accept_invitation":
{ Args: { "p_token": string }; Returns: string
                           },
"apply_error_occurrence":
{ Args: { "p_action": string,"p_comment": boolean,"p_count": number,"p_delivery_id": string,"p_event": Json,"p_expected_ticket_id": string,"p_expected_version": number,"p_fingerprint": string,"p_group_id": string,"p_integration_id": string,"p_org_id": string,"p_ticket": Json }; Returns: Json
                           },
"apply_error_signal":
{ Args: { "p_delivery_id": string,"p_details": Json,"p_fingerprint": string,"p_integration_id": string,"p_org_id": string,"p_signal": string }; Returns: Json
                           },
"create_integration":
{ Args: { "p_config": Json,"p_default_assignee_id": string,"p_default_priority": Database["public"]['Enums']["ticket_priority"],"p_name": string,"p_org_id": string,"p_project_id": string,"p_type": Database["public"]['Enums']["integration_type"] }; Returns: {
              "integration_id": string,"signing_secret": string
            }[]
                           },
"create_organization":
{ Args: { "p_name": string,"p_slug": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"default_locale": string,
"id": string,
"name": string,
"slug": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "organizations"
        isOneToOne: true
        isSetofReturn: false
      } },
"create_project_status":
{ Args: { "p_category": Database["public"]['Enums']["status_category"],"p_name": string,"p_org_id": string,"p_project_id": string }; Returns: {
              "category": Database["public"]['Enums']["status_category"],
"created_at": string,
"id": string,
"is_initial": boolean,
"key": string,
"name": string | null,
"organization_id": string,
"position": number,
"project_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "project_statuses"
        isOneToOne: true
        isSetofReturn: false
      } },
"create_ticket":
{ Args: { "p_actor_id": string,"p_assignee_id": string,"p_description": string,"p_due_date": string,"p_labels": (string)[],"p_org_id": string,"p_parent_id": string,"p_priority": Database["public"]['Enums']["ticket_priority"],"p_project_id": string,"p_rank": string,"p_source": Database["public"]['Enums']["ticket_source"],"p_status_key"?: string,"p_title": string,"p_type": Database["public"]['Enums']["ticket_type"] }; Returns: {
              "assignee_id": string | null,
"created_at": string,
"description": string | null,
"due_date": string | null,
"id": string,
"key": string,
"last_actor_id": string | null,
"number": number,
"organization_id": string,
"parent_id": string | null,
"priority": Database["public"]['Enums']["ticket_priority"],
"project_id": string,
"rank": string,
"reporter_id": string,
"search_vector": unknown,
"source": Database["public"]['Enums']["ticket_source"],
"status_category": Database["public"]['Enums']["status_category"],
"status_id": string,
"title": string,
"type": Database["public"]['Enums']["ticket_type"],
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "tickets"
        isOneToOne: true
        isSetofReturn: false
      } },
"delete_project_status":
{ Args: { "p_org_id": string,"p_status_id": string,"p_target_status_id": string }; Returns: number
                           },
"get_integration_for_ingest":
{ Args: { "p_integration_id": string }; Returns: {
              "api_token": string,"config": Json,"default_assignee_id": string,"default_priority": Database["public"]['Enums']["ticket_priority"],"enabled": boolean,"id": string,"name": string,"organization_id": string,"project_archived": boolean,"project_id": string,"project_key": string,"signing_secret": string,"type": Database["public"]['Enums']["integration_type"]
            }[]
                           },
"invitation_preview":
{ Args: { "p_token": string }; Returns: {
              "email_masked": string,"org_name": string,"role": Database["public"]['Enums']["org_role"],"status": string
            }[]
                           },
"move_ticket":
{ Args: { "p_actor_id"?: string,"p_org_id": string,"p_rank": string,"p_status_key": string,"p_ticket_id": string }; Returns: {
              "assignee_id": string | null,
"created_at": string,
"description": string | null,
"due_date": string | null,
"id": string,
"key": string,
"last_actor_id": string | null,
"number": number,
"organization_id": string,
"parent_id": string | null,
"priority": Database["public"]['Enums']["ticket_priority"],
"project_id": string,
"rank": string,
"reporter_id": string,
"search_vector": unknown,
"source": Database["public"]['Enums']["ticket_source"],
"status_category": Database["public"]['Enums']["status_category"],
"status_id": string,
"title": string,
"type": Database["public"]['Enums']["ticket_type"],
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "tickets"
        isOneToOne: true
        isSetofReturn: false
      } },
"reorder_project_statuses":
{ Args: { "p_org_id": string,"p_project_id": string,"p_status_ids": (string)[] }; Returns: undefined
                           },
"set_column_ranks":
{ Args: { "p_org_id": string,"p_ranks": (string)[],"p_status_id": string,"p_ticket_ids": (string)[] }; Returns: number
                           },
"set_initial_project_status":
{ Args: { "p_org_id": string,"p_status_id": string }; Returns: undefined
                           },
"set_integration_secrets":
{ Args: { "p_api_token": string,"p_integration_id": string,"p_rotate": boolean,"p_signing_secret": string }; Returns: string
                           },
"set_ticket_labels":
{ Args: { "p_actor_id"?: string,"p_label_names": (string)[],"p_org_id": string,"p_ticket_id": string }; Returns: undefined
                           },
"sync_app_settings":
{ Args: { "p_attachment_max_bytes": number,"p_org_creation_enabled": boolean }; Returns: undefined
                           },
"touch_api_token":
{ Args: { "p_token_id": string }; Returns: undefined
                           },
"transfer_ownership":
{ Args: { "p_org": string,"p_user": string }; Returns: undefined
                           },
"update_project_status":
{ Args: { "p_category": Database["public"]['Enums']["status_category"],"p_name": string,"p_org_id": string,"p_status_id": string }; Returns: {
              "category": Database["public"]['Enums']["status_category"],
"created_at": string,
"id": string,
"is_initial": boolean,
"key": string,
"name": string | null,
"organization_id": string,
"position": number,
"project_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "project_statuses"
        isOneToOne: true
        isSetofReturn: false
      } },
"update_ticket":
{ Args: { "p_actor_id"?: string,"p_org_id": string,"p_patch": Json,"p_ticket_id": string }; Returns: {
              "assignee_id": string | null,
"created_at": string,
"description": string | null,
"due_date": string | null,
"id": string,
"key": string,
"last_actor_id": string | null,
"number": number,
"organization_id": string,
"parent_id": string | null,
"priority": Database["public"]['Enums']["ticket_priority"],
"project_id": string,
"rank": string,
"reporter_id": string,
"search_vector": unknown,
"source": Database["public"]['Enums']["ticket_source"],
"status_category": Database["public"]['Enums']["status_category"],
"status_id": string,
"title": string,
"type": Database["public"]['Enums']["ticket_type"],
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "tickets"
        isOneToOne: true
        isSetofReturn: false
      } }
          }
          Enums: {
            "activity_kind": "ticket_created"|"field_changed"|"label_added"|"label_removed"|"comment_added"|"comment_edited"|"comment_deleted"|"attachment_added"|"attachment_removed"|"ticket_deleted"|"error_linked"|"error_regressed"|"external_signal","comment_kind": "user"|"system","delivery_status": "pending"|"processed"|"failed"|"ignored","enrichment_status": "not_needed"|"pending"|"done"|"failed","error_level": "debug"|"info"|"warning"|"error"|"fatal","integration_type": "sentry"|"cloudwatch_sns"|"cloudwatch_logs"|"generic_webhook","notification_kind": "assigned"|"mentioned"|"commented"|"status_changed"|"error_created"|"error_reopened","org_role": "viewer"|"member"|"admin"|"owner","principal_kind": "user"|"api_token"|"integration","status_category": "todo"|"in_progress"|"done","ticket_priority": "lowest"|"low"|"medium"|"high"|"highest","ticket_source": "manual"|"mcp"|"sentry"|"cloudwatch_alarm"|"cloudwatch_logs"|"webhook","ticket_type": "bug"|"task"|"story"|"epic"|"subtask","workflow_mode": "free"|"restricted"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "activity_kind": ["ticket_created", "field_changed", "label_added", "label_removed", "comment_added", "comment_edited", "comment_deleted", "attachment_added", "attachment_removed", "ticket_deleted", "error_linked", "error_regressed", "external_signal"],"comment_kind": ["user", "system"],"delivery_status": ["pending", "processed", "failed", "ignored"],"enrichment_status": ["not_needed", "pending", "done", "failed"],"error_level": ["debug", "info", "warning", "error", "fatal"],"integration_type": ["sentry", "cloudwatch_sns", "cloudwatch_logs", "generic_webhook"],"notification_kind": ["assigned", "mentioned", "commented", "status_changed", "error_created", "error_reopened"],"org_role": ["viewer", "member", "admin", "owner"],"principal_kind": ["user", "api_token", "integration"],"status_category": ["todo", "in_progress", "done"],"ticket_priority": ["lowest", "low", "medium", "high", "highest"],"ticket_source": ["manual", "mcp", "sentry", "cloudwatch_alarm", "cloudwatch_logs", "webhook"],"ticket_type": ["bug", "task", "story", "epic", "subtask"],"workflow_mode": ["free", "restricted"]
          }
        }
} as const
