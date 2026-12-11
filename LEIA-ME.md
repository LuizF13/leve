# Leve: otimizador

App estilo Apple para Windows 11: fecha aplicativos, liga e desliga a inicialização e abre o desinstalador oficial dos programas.
Processos, serviços e componentes do Windows ficam protegidos.

## Comandos do dia a dia

Abrir o app em modo de teste:

```powershell
npm start
```

Gerar o instalador (sai em `dist\Leve-Setup-<versão>.exe`):

```powershell
npm run dist
```

Regerar os ícones Solar (só se mudar a lista em `scripts/build-icons.js`):

```powershell
npm run icons
```

## Atualização automática

O app instalado procura versão nova no GitHub Releases (github.com/LuizF13/leve) quando abre e a cada 2 horas.
Ele baixa em segundo plano e mostra um botão "Reiniciar" na barra lateral.

### Configuração (uma vez só)

1. Crie um repositório **público** chamado `leve` no GitHub. Público porque os apps baixam a atualização de lá sem senha.
2. Envie o código (o Git abre o navegador para você entrar na conta na primeira vez):

```powershell
git init
```

```powershell
git add .
```

```powershell
git commit -m "Leve 1.0.0"
```

```powershell
git branch -M main
```

```powershell
git remote add origin https://github.com/LuizF13/leve.git
```

```powershell
git push -u origin main
```

### Para lançar uma versão nova

Depois de mudar o código, rode estes dois comandos:

```powershell
npm version patch
```

```powershell
git push --follow-tags
```

O `npm version patch` sobe a versão (1.0.0 → 1.0.1) e cria a tag. Ao receber a tag, o GitHub monta o instalador sozinho (arquivo `.github/workflows/release.yml`) e publica o Release.
Em poucas horas, todo mundo que tem o Leve instalado recebe a atualização. Use `npm version minor` para mudanças maiores (1.0.x → 1.1.0).

## Observações

- Sem certificado de assinatura de código, o Windows SmartScreen mostra "O Windows protegeu o computador" na primeira instalação. É só clicar em "Mais informações" → "Executar assim mesmo". Para tirar o aviso, é preciso comprar um certificado de assinatura.
- Ícones: coleção Solar (480 Design), licença CC BY 4.0, via icones.js.org.
