-- Natureza da despesa (visão 50/30/20) na categoria mãe do PF.
-- Subcategorias herdam a natureza da mãe; a coluna fica NULL nelas.
-- Rodar no SQL Editor do Supabase ANTES do deploy (o app já lê a coluna).

ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS nature text
  CHECK (nature IN ('essencial', 'estilo_de_vida', 'financeiro'));

COMMENT ON COLUMN public.categories.nature IS
  'Natureza 50/30/20 da categoria mãe de despesa no PF: essencial, estilo_de_vida ou financeiro.';

-- Preenche as mães de despesa dos perfis PF pelos nomes conhecidos (antes e
-- depois da reorganização de dez/2026). Só toca em quem ainda está NULL.
-- "Transferência" e "Cartão de crédito (fatura)" ficam de fora: não são gasto.
UPDATE public.categories c
SET nature = m.nature
FROM (VALUES
  ('Moradia', 'essencial'),
  ('Alimentação', 'essencial'),
  ('Saúde', 'essencial'),
  ('Educação', 'essencial'),
  ('Transporte', 'essencial'),
  ('Impostos', 'essencial'),
  ('Impostos e Taxas', 'essencial'),
  ('Pets', 'essencial'),
  ('Cuidados Pessoais', 'estilo_de_vida'),
  ('Cuidados pessoais e vestuário', 'estilo_de_vida'),
  ('Vestuário', 'estilo_de_vida'),
  ('Lazer e Entretenimento', 'estilo_de_vida'),
  ('Lazer e viagens', 'estilo_de_vida'),
  ('Assinaturas', 'estilo_de_vida'),
  ('Presentes', 'estilo_de_vida'),
  ('Outros', 'estilo_de_vida'),
  ('Financiamento', 'financeiro'),
  ('Financiamentos e dívidas', 'financeiro'),
  ('Finanças e Dívidas', 'financeiro'),
  ('Dívidas', 'financeiro'),
  ('Nerd Rico', 'financeiro'),
  ('Nerd Rico (dívidas da empresa)', 'financeiro'),
  ('Ferramentas Financeiras', 'financeiro'),
  ('Ferramentas de Investimento', 'financeiro')
) AS m(name, nature)
JOIN public.entities e ON e.type = 'personal'
WHERE c.name = m.name
  AND c.entity_id = e.id
  AND c.type = 'expense'
  AND c.parent_id IS NULL
  AND c.nature IS NULL;

NOTIFY pgrst, 'reload schema';

-- Conferência:
-- SELECT name, nature FROM public.categories
-- WHERE type = 'expense' AND parent_id IS NULL ORDER BY nature NULLS FIRST, name;
