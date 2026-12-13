-- 20261212110000 required every question word to appear in the document, so a
-- natural question such as "What is the car price?" matched nothing while the
-- same words without "what/is/the" matched. Rank with any meaningful word of the
-- question instead, drop filler words, and keep the same relevance floor.
create or replace function public.rank_employee_knowledge(
  employee public.ai_employees, p_embedding vector(1536), p_embedding_model text, p_query text, p_limit integer
) returns table(chunk_id uuid,document_id uuid,document_title text,content text,similarity real)
language sql stable set search_path = public, extensions as $$
  with asked as (
    select string_agg(distinct word, ' | ') as query from unnest(
      tsvector_to_array(to_tsvector('simple', coalesce(p_query, '')))
    ) as word
    -- Filler words such as "the" would otherwise match every document.
    where to_tsvector('english', word) <> ''::tsvector
  ),
  candidate as (
    select c.id,c.document_id,d.title,c.content,c.chunk_index,
      case when c.embedding_model = p_embedding_model and p_embedding is not null and c.embedding is not null
        then 1 - (c.embedding <=> p_embedding) end as cosine,
      case when (select query from asked) is not null then
        ts_rank_cd(to_tsvector('simple', d.title) || c.search_vector,
          to_tsquery('simple', (select query from asked)))
        else 0 end as lexical
    from public.knowledge_chunks c
    join public.knowledge_documents d on d.id=c.document_id and d.organization_id=c.organization_id
    where d.organization_id=(employee).organization_id and d.status='ready'
      and ((employee).knowledge_access='all' or ((employee).knowledge_access='selected' and exists(
        select 1 from public.employee_knowledge_scopes s where s.employee_id=(employee).id and s.document_id=d.id)))
  )
  select c.id,c.document_id,c.title,c.content,
    (c.lexical + case when c.cosine between 0.55 and 1.00001 then c.cosine else 0 end)::real as score
  from candidate c where c.lexical > 0 or c.cosine between 0.55 and 1.00001
  order by score desc,c.chunk_index,c.id limit least(greatest(coalesce(p_limit,6),1),20);
$$;
revoke all on function public.rank_employee_knowledge(public.ai_employees,vector,text,text,integer)
  from public, anon, authenticated, service_role;
