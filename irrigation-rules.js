export function irrigationAdvice({ soil, threshold, stale, rain }) {
  if (soil == null) return {
    title: 'Aguardando leitura', detail: 'A orientação aparece após a primeira medição do solo.'
  };
  if (stale) return {
    title: 'Leitura desatualizada', detail: 'Faça uma nova leitura antes de decidir sobre a rega.', warning: true
  };
  if (soil < 20) return {
    title: 'Verificar solo muito seco',
    detail: 'A umidade está abaixo de 20%. Confira as condições do cultivo agora, mesmo se houver previsão de chuva.',
    warning: true
  };
  if (soil >= threshold) return {
    title: 'Monitorar sem irrigar',
    detail: 'O solo atende à meta de umidade. Acompanhe as próximas leituras.'
  };
  if (!rain) return {
    title: 'Verificar necessidade de rega',
    detail: 'O solo está abaixo da meta e a previsão está indisponível. Confira o cultivo antes de decidir.',
    warning: true
  };
  if (rain.peak >= 65 && rain.total >= 1) return {
    title: 'Aguardar e medir novamente',
    detail: 'O solo está abaixo da meta, mas há sinal de chuva nas próximas horas. Reavalie a umidade após a chuva ou se a previsão mudar.',
    warning: true
  };
  return {
    title: 'Verificar necessidade de rega',
    detail: 'O solo está abaixo da meta e a chuva prevista pode ser insuficiente. Confira o cultivo antes de irrigar.',
    warning: true
  };
}
